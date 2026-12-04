import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Json } from "../shared/basics.ts";
import type { HttpEnv } from "../shared/http.ts";
import { answerRequest } from "./answer.ts";
import { HAIKU_ARGV_BASE, haikuSchema } from "./haiku.ts";
import { newKnowledge } from "./size/knowledge.ts";
import type { ClaudeRun, Deps, Question, RunClaude, SignalFetch } from "./types.ts";

type Reply = { status: number; text: string } | "hang" | Error;

type Fetched = { url: string; signal: AbortSignal; body: { model: string; state: string; questions: Record<string, Json> } };

type Ran = { argv: Array<string>; stdin: string; timeoutMs: number; signal: AbortSignal };

const NOUL = { type: "noul", instructions: "Is this text a greeting?", criteria: { true: "a greeting", false: "anything else" } };
const NOUL_Q: Question = { type: "noul", instructions: "Is this text a greeting?", criteria: { true: "a greeting", false: "anything else" } };
const NOUL_CHARS = JSON.stringify({ q0: NOUL }).length;
const JEV: HttpEnv = { jevUrl: "https://jev.example/v1/systemone", key: "sk-test-key-123456" };
const HAIKU_ONLY: HttpEnv = {};
const ABANDONED = { deny: "request: the call was abandoned" };

const ok = (tokens?: number): Reply => ({ status: 200, text: JSON.stringify({ model: "d1-3b", answers: { q0: { type: "noul", noul: 0.9 } }, usage: tokens === undefined ? {} : { input_tokens: tokens, output_tokens: 0 } }) });
const http500: Reply = { status: 500, text: JSON.stringify({ detail: "boom" }) };
const claudeRun = (over: Partial<ClaudeRun> = {}): ClaudeRun => ({ code: 0, stdout: JSON.stringify({ type: "result", is_error: false, result: "", structured_output: { answers: { q0: { type: "noul", noul: 0.5 } } } }), stderr: "", tooLarge: false, timedOut: false, aborted: false, ...over });

const budgetTokens = (seconds: number) => {
  const a = 0.7 * 1.3;
  const b = 1.8e-5 * 1.3;

  return Math.floor((-a + Math.sqrt(a * a + 4 * b * seconds * 1000)) / (2 * b));
};

const one = (over: Record<string, Json> = {}) => ({ state: "Hello there!", questions: [NOUL], ...over }) satisfies Record<string, Json>;

const dirs: Array<string> = [];

function tempDir() {
  const d = mkdtempSync(join(tmpdir(), "jev-api-answer-"));

  dirs.push(d);

  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

function rig(opts: { replies?: Array<Reply>; haiku?: ClaudeRun | "hang"; clock?: Array<number>; densityFile?: string } = {}) {
  const fetched: Array<Fetched> = [];
  const ran: Array<Ran> = [];
  const replies = opts.replies ?? [ok()];
  const clock = opts.clock ?? [0];
  let seen: (() => void) | undefined;

  const ranSeen = new Promise<void>((resolve) => {
    seen = resolve;
  });

  let reads = 0;

  const fetch: SignalFetch = async (url, init, signal) => {
    fetched.push({ url, signal, body: JSON.parse(init.body) });

    const reply = replies[Math.min(fetched.length - 1, replies.length - 1)] ?? ok();

    if (reply === "hang") {
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    }

    if (reply instanceof Error) {
      throw reply;
    }

    return reply;
  };

  const runClaude: RunClaude = async (argv, stdin, timeoutMs, signal) => {
    ran.push({ argv, stdin, timeoutMs, signal });

    seen?.();

    const h = opts.haiku ?? claudeRun();

    if (h === "hang") {
      return new Promise<ClaudeRun>((resolve) => {
        signal.addEventListener("abort", () => resolve(claudeRun({ code: null, stdout: "", aborted: true })), { once: true });
      });
    }

    return h;
  };

  const deps: Deps = { fetch, runClaude, now: () => clock[Math.min(reads++, clock.length - 1)] ?? 0, densityFile: opts.densityFile };
  const call = (args: Record<string, Json>, config: HttpEnv = JEV, signal: AbortSignal = new AbortController().signal) => answerRequest(args, config, newKnowledge(), deps, signal);

  return { fetched, ran, ranSeen, call };
}

describe("defaults apply only where the call gives none", () => {
  for (const [label, timeout, ms] of [["no timeout", undefined, 20_000], ["timeout 7", 7, 7000], ["timeout 29.999", 29.999, 29_999], ["timeout 30", 30, 30_000], ["timeout 30.001", 30.001, 30_000], ["timeout 9999999", 9_999_999, 30_000], ["timeout \"10\"", "10", 20_000]] as const) {
    it(`${label} gives a ${ms} ms deadline`, async () => {
      const t = rig();

      await t.call(timeout === undefined ? one() : one({ timeout }), HAIKU_ONLY);

      expect(t.ran[0]?.timeoutMs).toBe(ms);
    });
  }

  it("no overflow gives haiku mode: an oversized call is answered by Haiku and sends nothing", async () => {
    const t = rig();

    const r = await t.call(one({ state: "a".repeat(100_000), timeout: 20 }));

    expect(r.result).toBeDefined();
    expect(t.fetched).toHaveLength(0);
    expect(t.ran).toHaveLength(1);
  });

  it("overflow error refuses an oversized call with the numbers and sends nothing", async () => {
    const t = rig();

    const r = await t.call(one({ state: "a".repeat(100_000), timeout: 20, overflow: "error" }));

    expect(r.deny).toMatch(/^request: state too large for the timeout of 20 s/);
    expect(t.fetched).toHaveLength(0);
    expect(t.ran).toHaveLength(0);
  });

  it("an invalid overflow and an invalid input are input errors before any I/O", async () => {
    const t = rig();

    expect(await t.call(one({ overflow: "cut" }))).toEqual({ deny: "request: overflow must be one of error, truncate, haiku" });

    expect(await t.call({ state: 1 })).toEqual({ deny: "request: state must be a non-empty string" });

    expect(t.fetched).toHaveLength(0);
    expect(t.ran).toHaveLength(0);
  });
});

describe("the Haiku-only path (no Jev variable set)", () => {
  it("runs the child with the fixed argv plus the schema and the prompt on stdin, and fetches nothing", async () => {
    const t = rig();

    const r = await t.call(one(), HAIKU_ONLY);

    expect(r).toEqual({ result: JSON.stringify([{ type: "noul", noul: 0.5 }]) });
    expect(t.fetched).toHaveLength(0);
    expect(t.ran[0]?.argv).toEqual([...HAIKU_ARGV_BASE, "--json-schema", JSON.stringify(haikuSchema([NOUL_Q]))]);
    expect(t.ran[0]?.stdin).toBe(`Text:\nHello there!\n\nQuestions (JSON):\n${JSON.stringify({ q0: NOUL })}`);
  });

  it("passes a state of exactly 150000 characters whole and cuts one of 150001", async () => {
    const t = rig();

    await t.call(one({ state: "b".repeat(150_000) }), HAIKU_ONLY);

    await t.call(one({ state: "b".repeat(150_001) }), HAIKU_ONLY);

    expect(t.ran[0]?.stdin).toContain("b".repeat(150_000));
    expect(t.ran[0]?.stdin.includes("omitted")).toBe(false);
    expect(t.ran[1]?.stdin).toContain("characters omitted");
    expect((t.ran[1]?.stdin.length ?? 0) < 150_000 + 1000).toBe(true);
  });

  it("never writes the density file", async () => {
    const file = join(tempDir(), "density.json");
    const t = rig({ densityFile: file });

    await t.call(one(), HAIKU_ONLY);

    expect(existsSync(file)).toBe(false);
  });
});

describe("Haiku takes over an HTTP error within the time left", () => {
  it("the child gets the timeout less the time the request used, on the injected clock", async () => {
    const t = rig({ replies: [http500], clock: [1000, 4000] });

    const r = await t.call(one({ timeout: 20 }));

    expect(r.result).toBeDefined();
    expect(t.ran[0]?.timeoutMs).toBe(17_000);
  });

  it("with no time left the HTTP error is answered and no child starts", async () => {
    const t = rig({ replies: [http500], clock: [0, 20_000] });

    expect(await t.call(one({ timeout: 20 }))).toEqual({ deny: "request: HTTP 500: boom; no time left for the Haiku fallback" });

    expect(t.ran).toHaveLength(0);
  });

  it("abandoned before any I/O answers the abandonment and sends nothing", async () => {
    const t = rig();

    expect(await t.call(one(), JEV, AbortSignal.abort())).toEqual(ABANDONED);

    expect(t.fetched).toHaveLength(0);
    expect(t.ran).toHaveLength(0);
  });

  it("abandoned while the Haiku child runs on the Haiku-only path", async () => {
    const t = rig({ haiku: "hang" });
    const ctl = new AbortController();
    const pending = t.call(one(), HAIKU_ONLY, ctl.signal);

    await t.ranSeen;

    ctl.abort();

    expect(await pending).toEqual(ABANDONED);
  });

  it("abandoned while the Haiku child runs after an HTTP takeover", async () => {
    const t = rig({ replies: [http500], haiku: "hang" });
    const ctl = new AbortController();
    const pending = t.call(one(), JEV, ctl.signal);

    await t.ranSeen;

    ctl.abort();

    expect(await pending).toEqual(ABANDONED);
  });
});

describe("redaction and the density file", () => {
  it("an error that quotes the bearer key is redacted", async () => {
    const key = "sk-SECRET-1234567890";
    const t = rig({ replies: [new Error(`Header 'Authorization' has invalid value: 'Bearer ${key}\nX'`)] });

    const r = await t.call(one(), { jevUrl: "https://jev.example/x", key });

    expect(r.deny).toMatch(/^request: /);
    expect(r.deny).not.toContain(key);
    expect(r.deny).toContain("<TYPESAFE_API_KEY>");
  });

  it("an answer that moves the density more than a tenth writes density.json", async () => {
    const file = join(tempDir(), "density.json");
    const t = rig({ replies: [ok(3000)], densityFile: file });

    expect((await t.call(one({ state: "a".repeat(20_000), timeout: 30 }))).result).toBeDefined();

    await vi.waitFor(() => expect(existsSync(file)).toBe(true));

    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ n: 1 });
  });

  it("a stored sparse density widens the preflight edge up to 8 characters per token", async () => {
    const file = join(tempDir(), "density.json");

    writeFileSync(file, JSON.stringify({ v: 7.9, n: 9 }));

    const edge = Math.floor((budgetTokens(20) - 26) * 8 - NOUL_CHARS);
    const fits = rig({ densityFile: file });
    const over = rig({ densityFile: file });

    expect((await fits.call(one({ state: "a".repeat(edge), timeout: 20, overflow: "error" }))).deny).toBeUndefined();

    expect(fits.fetched).toHaveLength(1);

    expect((await over.call(one({ state: "a".repeat(edge + 1), timeout: 20, overflow: "error" }))).deny).toMatch(/^request: state too large/);

    expect(over.fetched).toHaveLength(0);
  });
});
