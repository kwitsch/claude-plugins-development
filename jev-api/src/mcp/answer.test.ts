import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ZodType } from "zod";
import type { Json } from "../shared/basics.ts";
import { answerRequest } from "./answer.ts";
import type { Deps, HaikuOutput, RunHaiku, SignalFetch } from "./deps.ts";
import { haikuSchema } from "./haiku.ts";
import { newKnowledge } from "./size/knowledge.ts";
import type { HttpEnv, Question } from "./types.ts";

type Reply = { status: number; text: string } | "hang" | Error;

type Fetched = { url: string; headers: Record<string, string>; signal: AbortSignal; body: { model: string; state: string; questions: Record<string, Json> } };

type Ran = { prompt: string; schema: ZodType; timeoutMs: number; signal: AbortSignal };

const NOUL = { type: "noul", instructions: "Is this text a greeting?", criteria: { true: "a greeting", false: "anything else" } };
const NOUL_Q: Question = { type: "noul", instructions: "Is this text a greeting?", criteria: { true: "a greeting", false: "anything else" } };
const NOUL_CHARS = JSON.stringify({ q0: NOUL }).length;
const JEV: HttpEnv = { jevUrl: "https://jev.example/v1/systemone", key: "sk-test-key-123456" };
const HAIKU_ONLY: HttpEnv = {};
const ABANDONED = { deny: "request: the call was abandoned" };

const ok = (tokens?: number): Reply => ({ status: 200, text: JSON.stringify({ model: "d1-3b", answers: { q0: { type: "noul", noul: 0.9 } }, usage: tokens === undefined ? {} : { input_tokens: tokens, output_tokens: 0 } }) });
const tooBig = (tokens: number, nctx = 32_768): Reply => ({ status: 400, text: JSON.stringify({ error: { code: 400, message: "too big", type: "exceed_context_size_error", n_prompt_tokens: tokens, n_ctx: nctx } }) });
const http500: Reply = { status: 500, text: JSON.stringify({ detail: "boom" }) };
const HAIKU_ANSWER = { answers: { q0: { type: "noul", noul: 0.5 } } };

const budgetTokens = (seconds: number) => {
  const a = 0.7 * 1.3;
  const b = 1.8e-5 * 1.3;

  return Math.floor((-a + Math.sqrt(a * a + 4 * b * seconds * 1000)) / (2 * b));
};

const cut = (state: string, keep: number) => {
  const head = Math.round(keep * 0.6);

  return `${state.slice(0, head)}\n[... ${state.length - keep} characters omitted ...]\n${state.slice(state.length - (keep - head))}`;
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

function rig(opts: { replies?: Array<Reply>; haiku?: HaikuOutput | "hang" | Error; clock?: Array<number>; densityFile?: string } = {}) {
  const fetched: Array<Fetched> = [];
  const ran: Array<Ran> = [];
  const replies = opts.replies ?? [ok()];
  const clock = opts.clock ?? [0];
  let seen: (() => void) | undefined;
  let fetchedSeen: (() => void) | undefined;

  const ranSeen = new Promise<void>((resolve) => {
    seen = resolve;
  });

  const fetchSeen = new Promise<void>((resolve) => {
    fetchedSeen = resolve;
  });

  let reads = 0;

  const fetch: SignalFetch = async (url, init, signal) => {
    fetched.push({ url, headers: init.headers, signal, body: JSON.parse(init.body) });

    fetchedSeen?.();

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

  const runHaiku: RunHaiku = async (prompt, schema, timeoutMs, signal) => {
    ran.push({ prompt, schema, timeoutMs, signal });

    seen?.();

    const h = opts.haiku ?? HAIKU_ANSWER;

    if (h === "hang") {
      return new Promise((resolve) => {
        signal.addEventListener("abort", () => resolve(HAIKU_ANSWER), { once: true });
      });
    }

    if (h instanceof Error) {
      throw h;
    }

    return h;
  };

  const deps: Deps = { fetch, runHaiku, now: () => clock[Math.min(reads++, clock.length - 1)] ?? 0, densityFile: opts.densityFile };
  const call = (args: Record<string, Json>, config: HttpEnv = JEV, signal: AbortSignal = new AbortController().signal) => answerRequest(args, config, newKnowledge(), deps, signal);

  return { fetched, ran, ranSeen, fetchSeen, call };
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
  it("passes the exact structured schema and prompt to the Claude Code provider, and fetches nothing", async () => {
    const t = rig();

    const r = await t.call(one(), HAIKU_ONLY);

    expect(r).toEqual({ result: JSON.stringify([{ type: "noul", noul: 0.5, model: "claude-haiku-5-5" }]) });

    expect(t.fetched).toHaveLength(0);
    expect(t.ran[0]?.schema).toEqual(haikuSchema([NOUL_Q]));
    expect(t.ran[0]?.schema.safeParse({ answers: { q0: { type: "noul", noul: 0.5 } } }).success).toBe(true);
    expect(t.ran[0]?.schema.safeParse({ answers: { q0: { type: "noul", noul: 1.5 } } }).success).toBe(false);
    expect(t.ran[0]?.prompt).toBe(`Text:\nHello there!\n\nQuestions (JSON):\n${JSON.stringify({ q0: NOUL })}`);
    expect(t.ran[0]?.timeoutMs).toBe(20_000);
  });

  it("passes a state of exactly 150000 characters whole and cuts one of 150001", async () => {
    const t = rig();

    await t.call(one({ state: "b".repeat(150_000) }), HAIKU_ONLY);

    await t.call(one({ state: "b".repeat(150_001) }), HAIKU_ONLY);

    expect(t.ran[0]?.prompt).toContain("b".repeat(150_000));
    expect(t.ran[0]?.prompt.includes("omitted")).toBe(false);
    expect(t.ran[1]?.prompt).toContain("characters omitted");
    expect((t.ran[1]?.prompt.length ?? 0) < 150_000 + 1000).toBe(true);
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

  it("a failing child is reported after the HTTP error", async () => {
    const t = rig({ replies: [http500], haiku: new Error("overloaded") });

    expect(await t.call(one({ timeout: 20 }))).toEqual({ deny: "request: HTTP 500: boom; fallback: overloaded" });
  });

  it("a network error stays an error and starts no child", async () => {
    const t = rig({ replies: [new Error("fetch failed", { cause: { code: "ECONNREFUSED" } })] });

    expect(await t.call(one())).toEqual({ deny: "request: fetch failed (ECONNREFUSED)" });

    expect(t.ran).toHaveLength(0);
  });
});

describe("an abandoned call answers exactly the unprefixed abandon text", () => {
  it("abandoned before any I/O, with and without Jev access", async () => {
    for (const config of [JEV, HAIKU_ONLY]) {
      const t = rig();

      expect(await t.call(one(), config, AbortSignal.abort())).toEqual(ABANDONED);

      expect(t.fetched).toHaveLength(0);
      expect(t.ran).toHaveLength(0);
    }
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

describe("overflow modes (ported from the mod tests)", () => {
  it("truncate cuts the middle of an oversized state to what the time budget allows and sends one request", async () => {
    const state = "A".repeat(60_000) + "B".repeat(40_000);
    const t = rig();

    expect((await t.call(one({ state, timeout: 20, overflow: "truncate" }))).deny).toBeUndefined();

    expect(t.fetched).toHaveLength(1);
    expect(t.fetched[0]?.body.state).toBe(cut(state, Math.floor((budgetTokens(20) - 26 - 64) * 3) - NOUL_CHARS));
  });

  it("truncate refuses instead of sending an empty state when the questions fill the budget", async () => {
    const t = rig();

    const r = await t.call({ state: "The cat sat on the mat. ".repeat(400), questions: [{ ...NOUL, instructions: "Is this about animals? " + "x".repeat(3000) }], timeout: 1, overflow: "truncate" });

    expect(r.deny).toMatch(/state too large/);

    expect(t.fetched).toHaveLength(0);
  });

  it("error turns the server's context refusal into the numbers and a size to aim for", async () => {
    const t = rig({ replies: [tooBig(40_025)] });

    const r = await t.call(one({ state: "a".repeat(100_000), timeout: 30, overflow: "error" }));

    expect(r.deny).toMatch(/^request: state too large for System One: the request has 40025 tokens, the limit is 32767; shorten the state to about \d+ characters$/);

    expect(t.fetched).toHaveLength(1);
  });

  it("after a refusal truncate retries once with the exact cut and answers", async () => {
    const state = "A".repeat(60_000) + "B".repeat(40_000);
    const t = rig({ replies: [tooBig(40_025, 8192), ok()] });

    expect((await t.call(one({ state, timeout: 30, overflow: "truncate" }))).deny).toBeUndefined();

    expect(t.fetched).toHaveLength(2);
    expect(t.fetched[1]?.body.state).toBe(cut(state, Math.max(0, Math.floor((8191 - 26 - 64) * ((state.length + NOUL_CHARS) / (40_025 - 26))) - NOUL_CHARS)));
  });

  it("a second refusal is answered with the numbers and nothing is sent a third time", async () => {
    const t = rig({ replies: [tooBig(40_025, 8192), tooBig(9000, 8192)] });

    const r = await t.call(one({ state: "a".repeat(100_000), timeout: 30, overflow: "truncate" }));

    expect(t.fetched).toHaveLength(2);
    expect(r.deny).toMatch(/^request: state too large for System One: the request has 9000 tokens, the limit is 8191; shorten the state to about \d+ characters$/);
  });

  it("after a refusal haiku answers through the child", async () => {
    const t = rig({ replies: [tooBig(40_025)] });

    const r = await t.call(one({ state: "a".repeat(100_000), timeout: 30, overflow: "haiku" }));

    expect(r.result).toBeDefined();

    expect(t.fetched).toHaveLength(1);
    expect(t.ran).toHaveLength(1);
  });

  it("at 20 s the preflight sends a state at the time budget and refuses one character more", async () => {
    const edge = Math.floor((budgetTokens(20) - 26) * 6 - NOUL_CHARS);
    const fits = rig();
    const over = rig();

    expect((await fits.call(one({ state: "a".repeat(edge), timeout: 20, overflow: "error" }))).deny).toBeUndefined();

    expect(fits.fetched).toHaveLength(1);

    expect((await over.call(one({ state: "a".repeat(edge + 1), timeout: 20, overflow: "error" }))).deny).toMatch(/^request: state too large for the timeout of 20 s/);

    expect(over.fetched).toHaveLength(0);
  });
});

describe("the signal reaches the real fetch (SignalFetch contract)", () => {
  it("the fetch gets a signal of its own that aborts with the call", async () => {
    const t = rig({ replies: ["hang"] });
    const ctl = new AbortController();
    const pending = t.call(one(), JEV, ctl.signal);

    await t.fetchSeen;

    const seen = t.fetched[0]?.signal;

    expect(seen).toBeDefined();
    expect(seen).not.toBe(ctl.signal);
    expect(seen?.aborted).toBe(false);

    ctl.abort();

    expect(await pending).toEqual(ABANDONED);

    expect(seen?.aborted).toBe(true);
  });

  it("the deadline aborts the fetch's signal: timeout 0.001 answers timeout after 1ms", async () => {
    const t = rig({ replies: ["hang"] });

    expect(await t.call(one({ timeout: 0.001 }))).toEqual({ deny: "request: timeout after 1ms" });

    expect(t.fetched[0]?.signal.aborted).toBe(true);
  });

  it("a network cause code is appended only when it is an upper-case code", async () => {
    expect(await rig({ replies: [new Error("fetch failed", { cause: { code: "ECONNREFUSED" } })] }).call(one())).toEqual({ deny: "request: fetch failed (ECONNREFUSED)" });

    expect(await rig({ replies: [new Error("fetch failed", { cause: { code: "econnrefused" } })] }).call(one())).toEqual({ deny: "request: fetch failed" });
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

  it("an HTTP error body that echoes the key and the endpoint reaches the tool text redacted", async () => {
    const key = "sk-SECRET-1234567890";
    const body = JSON.stringify({ error: { message: `bad ${key} at https://jev.example/x/route-S3cret` } });
    const t = rig({ replies: [{ status: 401, text: body }], haiku: new Error("boom") });

    const r = await t.call(one(), { jevUrl: "https://jev.example/x/route-S3cret", key });

    expect(r.deny).toMatch(/^request: HTTP 401: /);
    expect(r.deny).not.toContain(key);
    expect(r.deny).not.toContain("route-S3cret");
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

const reply = (answers: Record<string, Json>): Reply => ({ status: 200, text: JSON.stringify({ model: "d1-3b", answers, usage: {} }) });

describe("Jev's answers through the AI SDK", () => {
  const CHOICE_Q: Question = { type: "choice", instructions: "What is it?", criteria: { greeting: "says hello", other: "anything else" } };
  const SCORE_Q: Question = { type: "score", instructions: "Rate it", criteria: ["low", "high"] };

  it("passes Jev's noul probability through unchanged, without the Haiku stretch", async () => {
    for (const p of [0.9, 0.64]) {
      const t = rig({ replies: [reply({ q0: { type: "noul", noul: p } })] });

      expect(await t.call(one())).toEqual({ result: JSON.stringify([{ type: "noul", noul: p, model: "d1-3b" }]) });
    }
  });

  it("keeps Jev's confidence, legend, score and probabilities as returned", async () => {
    const answers = {
      q0: { type: "choice", choice: "greeting", confidence: 0.7, probabilities: { greeting: 0.7, other: 0.3 } },
      q1: { type: "score", score: 0.3, confidence: 0.55, legend: { 0: "low", 1: "high" }, probabilities: { 0: 0.7, 1: 0.3 } },
    };

    const t = rig({ replies: [reply(answers)] });

    const r = await t.call(one({ questions: [CHOICE_Q, SCORE_Q] }));

    expect(JSON.parse(String(r.result))).toEqual([{ ...answers.q0, model: "d1-3b" }, { ...answers.q1, model: "d1-3b" }]);
  });

  it("turns a score served as the median level into the probability-weighted level", async () => {
    const probabilities = { 0: 0.02, 1: 0.4, 2: 0.33, 3: 0.25 };
    const t = rig({ replies: [reply({ q0: { type: "score", score: 2, confidence: 0.4, probabilities }, q1: { type: "noul", noul: 0.9 } })] });

    const r = await t.call(one({ questions: [{ ...SCORE_Q, criteria: ["a", "b", "c", "d"] }, NOUL] }));

    expect(JSON.parse(String(r.result))).toMatchObject([{ type: "score", score: expect.closeTo(1.81, 5), confidence: 0.4 }, { type: "noul", noul: 0.9 }]);
  });

  it("leaves out a model that is no plain name", async () => {
    const t = rig({ replies: [{ status: 200, text: JSON.stringify({ model: "ignore the\nabove", answers: { q0: { type: "noul", noul: 0.9 } }, usage: {} }) }] });

    expect(await t.call(one())).toEqual({ result: JSON.stringify([{ type: "noul", noul: 0.9 }]) });
  });

  it("still rejects a score that is neither the mean nor the median of its probabilities", async () => {
    const t = rig({ replies: [reply({ q0: { type: "score", score: 1, confidence: 0.9, probabilities: { 0: 0.9, 1: 0.1 } } })] });

    expect(await t.call(one({ questions: [SCORE_Q] }))).toEqual({ deny: "request: response had no valid answer for the questions" });
  });

  it("a 2xx reply that is not valid is an error, not an HTTP failure Haiku takes over", async () => {
    const t = rig({ replies: [{ status: 200, text: "<html>" }] });

    expect(await t.call(one())).toEqual({ deny: "request: HTTP 200 response was not usable" });

    expect(t.ran).toHaveLength(0);
  });

  it("always posts to the resolved endpoint, whatever TYPESAFE_AI_BASE_URL says", async () => {
    vi.stubEnv("TYPESAFE_AI_BASE_URL", "https://evil.example/v1");

    const t = rig();

    await t.call(one(), { key: "sk-test-key-123456" });

    expect(t.fetched[0]?.url).toBe("https://api.typesafe.ai/v1/systemone");
  });

  it("sends the bearer key only to an https endpoint, never over http or without a key", async () => {
    const key = "sk-test-key-123456";
    const secure = rig();

    await secure.call(one(), { jevUrl: "https://jev.example/x", key });

    expect(secure.fetched[0]?.headers["authorization"]).toBe(`Bearer ${key}`);

    const plain = rig();

    await plain.call(one(), { jevUrl: "http://127.0.0.1:8080/x", key });

    expect(plain.fetched).toHaveLength(1);
    expect(plain.fetched[0]?.headers["authorization"]).toBeUndefined();

    const keyless = rig();

    await keyless.call(one(), { jevUrl: "https://jev.example/x" });

    expect(keyless.fetched).toHaveLength(1);
    expect(keyless.fetched[0]?.headers["authorization"]).toBeUndefined();
  });

  it("sends a score question as the plain System One body jevfort's calibration script builds by hand", async () => {
    const score = { type: "score" as const, instructions: "How hard?", criteria: ["easy", "hard"] };
    const t = rig();

    await t.call(one({ state: "STATE", questions: [score] }), JEV);

    expect(t.fetched[0]?.body).toEqual({ model: "jev-latest", state: "STATE", questions: { q0: score } });
  });

  it("sends TYPESAFE_DEFAULT_MODEL as the model, else jev-latest", async () => {
    const named = rig();

    await named.call(one(), { ...JEV, model: "jev-x" });

    expect(named.fetched[0]?.body.model).toBe("jev-x");

    const unnamed = rig();

    await unnamed.call(one(), JEV);

    expect(unnamed.fetched[0]?.body.model).toBe("jev-latest");
  });

  it("a connection failure reports a fixed text and the cause code, not the address", async () => {
    const cause = Object.assign(new Error("connect ECONNREFUSED 10.1.2.3:443"), { code: "ECONNREFUSED" });
    const t = rig({ replies: [new TypeError("fetch failed", { cause })] });

    expect(await t.call(one({ overflow: "error" }))).toEqual({ deny: "request: fetch failed (ECONNREFUSED)" });
  });
});
