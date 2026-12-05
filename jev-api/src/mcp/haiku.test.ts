import { statSync } from "node:fs";
import { basename } from "node:path";
import process from "node:process";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { Json } from "../shared/basics.ts";
import { askHaiku, HAIKU_ARGV_BASE, haikuSchema, spawnClaude, stopHaiku } from "./haiku.ts";
import type { ClaudeRun, Question, RunClaude } from "./types.ts";
import { MAX_BODY_BYTES } from "./util.ts";

const NOUL: Question = { type: "noul", instructions: "Is this text a greeting?" };
const CHOICE: Question = { type: "choice", instructions: "What is this text?", criteria: { greeting: "says hello", question: "asks something" } };
const SCORE: Question = { type: "score", instructions: "Rate the sentiment", criteria: ["negative", "neutral", "positive"] };
const UNIT = { type: "number", minimum: 0, maximum: 1 };
const GENERIC = { type: "object", properties: { answers: { type: "object" } }, required: ["answers"] };

const run = (over: Partial<ClaudeRun> = {}): ClaudeRun => ({ code: 0, stdout: "", stderr: "", tooLarge: false, timedOut: false, aborted: false, ...over });
const envelope = (fields: Record<string, Json>) => JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "", ...fields });
const answered = (answers: Record<string, Json>) => run({ stdout: envelope({ structured_output: { answers } }) });

async function ask(reply: ClaudeRun, questions: Array<Question> = [NOUL], timeoutMs = 20_000) {
  const calls: Array<{ argv: Array<string>; stdin: string; timeoutMs: number }> = [];

  const runClaude: RunClaude = async (argv, stdin, ms) => {
    calls.push({ argv, stdin, timeoutMs: ms });

    return reply;
  };

  const res = await askHaiku(runClaude, "Hello there!", questions, timeoutMs, new AbortController().signal);

  return { res, calls };
}

const first = async (reply: ClaudeRun, questions: Array<Question> = [NOUL]) => {
  const { res } = await ask(reply, questions);

  const list: Array<Record<string, Json>> = JSON.parse(typeof res.result === "string" ? res.result : "[]");

  return list[0];
};

afterEach(() => {
  vi.unstubAllEnvs();
});

const choice = (pad: number): Question => ({ type: "choice", instructions: "Pick", criteria: Object.fromEntries(Array.from({ length: 255 }, (_, i) => [`${"n".repeat(pad)}${i}`, "d"])) });

describe("haikuSchema", () => {
  it("asks a noul for its type and a probability", () => {
    expect(haikuSchema([NOUL])).toEqual({
      type: "object",
      properties: { answers: { type: "object", properties: { q0: { type: "object", properties: { type: { const: "noul" }, noul: UNIT }, required: ["type", "noul"] } }, required: ["q0"], additionalProperties: false } },
      required: ["answers"],
      additionalProperties: false,
    });
  });

  it("asks a choice for one of its options, a confidence and every option's probability", () => {
    expect(haikuSchema([CHOICE])).toMatchObject({
      properties: {
        answers: {
          properties: {
            q0: {
              type: "object",
              properties: { type: { const: "choice" }, choice: { type: "string", enum: ["greeting", "question"] }, confidence: UNIT, probabilities: { type: "object", properties: { greeting: UNIT, question: UNIT }, required: ["greeting", "question"] } },
              required: ["type", "choice", "confidence", "probabilities"],
            },
          },
        },
      },
    });
  });

  it("asks a score for a level from 0 to levels-1, a confidence and every level's probability", () => {
    expect(haikuSchema([SCORE])).toMatchObject({
      properties: {
        answers: {
          properties: {
            q0: {
              type: "object",
              properties: { type: { const: "score" }, score: { type: "number", minimum: 0, maximum: 2 }, confidence: UNIT, probabilities: { type: "object", properties: { 0: UNIT, 1: UNIT, 2: UNIT }, required: ["0", "1", "2"] } },
              required: ["type", "score", "confidence", "probabilities"],
            },
          },
        },
      },
    });
  });

  it("keys several questions q0, q1, q2, all required", () => {
    expect(haikuSchema([NOUL, CHOICE, SCORE])).toMatchObject({ properties: { answers: { required: ["q0", "q1", "q2"] } } });
  });

  it("falls back to the generic schema only above 100000 bytes", () => {
    let pad = 0;

    while (JSON.stringify(haikuSchema([choice(pad + 1)])).includes("\"enum\"")) {
      pad++;
    }

    const below = JSON.stringify(haikuSchema([choice(pad)]));

    expect(below).toContain("\"enum\"");
    expect(below.length).toBeLessThanOrEqual(100_000);
    expect(below.length + 3 * 255).toBeGreaterThan(100_000);
    expect(haikuSchema([choice(pad + 1)])).toEqual(GENERIC);
  });

  it("measures the schema in UTF-8 bytes: multibyte option names under 100000 characters still fall back", () => {
    const wide: Question = { type: "choice", instructions: "Pick", criteria: Object.fromEntries(Array.from({ length: 255 }, (_, i) => [`${"\u6F22".repeat(50)}${i}`, "d"])) };
    const chars = JSON.stringify(Object.keys(wide.type === "choice" ? wide.criteria : {})).length;

    expect(chars * 3).toBeLessThan(100_000);
    expect(Buffer.byteLength(JSON.stringify(Object.keys(wide.type === "choice" ? wide.criteria : {})), "utf8") * 3).toBeGreaterThan(100_000);
    expect(haikuSchema([wide])).toEqual(GENERIC);
  });
});

describe("askHaiku", () => {
  it("runs claude -p with the fixed flags plus the call's schema, the prompt on stdin and the call's timeout", async () => {
    const { calls } = await ask(answered({ q0: { type: "noul", noul: 0.5 } }));

    const argv = calls[0]?.argv ?? [];

    expect(HAIKU_ARGV_BASE).toEqual(["-p", "--model", "claude-haiku-5-5", "--output-format", "json", "--system-prompt", HAIKU_ARGV_BASE[6], "--tools", "", "--strict-mcp-config", "--setting-sources", "project", "--disable-slash-commands", "--no-session-persistence"]);
    expect(HAIKU_ARGV_BASE).not.toContain("--bare");
    expect(argv).toEqual([...HAIKU_ARGV_BASE, "--json-schema", JSON.stringify(haikuSchema([NOUL]))]);
    expect(argv[argv.indexOf("--model") + 1]).toBe("claude-haiku-5-5");
    expect(calls[0]?.stdin).toBe(`Text:\nHello there!\n\nQuestions (JSON):\n${JSON.stringify({ q0: NOUL })}`);
    expect(calls[0]?.timeoutMs).toBe(20_000);
  });

  it("the system prompt carries the calibration guidance", async () => {
    const { calls } = await ask(answered({ q0: { type: "noul", noul: 0.5 } }));

    const argv = calls[0]?.argv ?? [];
    const system = argv[argv.indexOf("--system-prompt") + 1] ?? "";

    expect(system).toMatch(/calibrated estimator/);
    expect(system).toMatch(/lowest level that fully handles the case/);
  });

  it("reads structured_output", async () => {
    expect((await ask(answered({ q0: { type: "noul", noul: 0.5 } }))).res).toEqual({ result: JSON.stringify([{ type: "noul", noul: 0.5 }]) });
  });

  it("reads result when structured_output is no object, with and without a code fence", async () => {
    const body = JSON.stringify({ answers: { q0: { type: "noul", noul: 0.5 } } });

    for (const result of [body, "```json\n" + body + "\n```\n", "```\n" + body + "\n```"]) {
      expect((await ask(run({ stdout: envelope({ structured_output: null, result }) }))).res).toEqual({ result: JSON.stringify([{ type: "noul", noul: 0.5 }]) });
    }
  });

  it("an is_error envelope is a fallback error with its result cut to 300 characters", async () => {
    expect((await ask(run({ stdout: envelope({ is_error: true, result: "rate limited" }) }))).res).toEqual({ deny: "request: fallback: rate limited" });

    expect((await ask(run({ stdout: envelope({ is_error: true, result: "x".repeat(400) }) }))).res).toEqual({ deny: `request: fallback: ${"x".repeat(300)}` });
  });

  it("output that is not JSON is an error: with exit 0 plainly, otherwise with the exit code and the cut stderr", async () => {
    expect((await ask(run({ stdout: "hello" }))).res).toEqual({ deny: "request: fallback: claude's output was not JSON" });

    expect((await ask(run({ code: 1, stdout: "", stderr: "boom\n" }))).res).toEqual({ deny: "request: fallback: claude exited 1: boom" });

    expect((await ask(run({ code: 2, stdout: "", stderr: "e".repeat(500) }))).res).toEqual({ deny: `request: fallback: claude exited 2: ${"e".repeat(300)}` });
  });

  it("an abandoned run answers the unprefixed abandon text, before a deadline that also fired", async () => {
    expect((await ask(run({ code: null, aborted: true, timedOut: true }))).res).toEqual({ deny: "request: the call was abandoned" });
  });

  it("a deadline, a missing CLI, another spawn error and a reply too large are fallback errors", async () => {
    expect((await ask(run({ code: null, timedOut: true }))).res).toEqual({ deny: "request: fallback: timeout after 20000ms" });

    expect((await ask(run({ code: null, spawnError: "ENOENT" }))).res).toEqual({ deny: "request: fallback: claude CLI not found on PATH" });

    expect((await ask(run({ code: null, spawnError: "EACCES" }))).res).toEqual({ deny: "request: fallback: EACCES" });

    expect((await ask(run({ code: null, tooLarge: true }))).res).toEqual({ deny: "request: fallback: Haiku's reply was too large" });
  });

  it("a reply that does not fit the question is an error, never a made-up answer", async () => {
    expect((await ask(answered({ q0: { type: "noul", noul: 1.5 } }))).res).toEqual({ deny: "request: fallback: Haiku's reply had no valid noul answer for questions[0]" });

    expect((await ask(answered({ q0: { type: "choice", choice: "other", confidence: 1, probabilities: { greeting: 1, question: 0 } } }), [CHOICE])).res).toEqual({ deny: "request: fallback: Haiku's reply had no valid choice answer for questions[0]" });

    expect((await ask(answered({ q0: { type: "score", score: 1, confidence: 1, probabilities: { 0: 0, 1: 0, 2: 0 } } }), [SCORE])).res).toEqual({ deny: "request: fallback: Haiku's reply had no valid score answer for questions[0]" });

    expect((await ask(answered({}))).res).toEqual({ deny: "request: fallback: Haiku's reply had no valid noul answer for questions[0]" });
  });

  it("stretches noul away from 0.5, normalizes choice probabilities and derives the score as the mean level", async () => {
    expect((await first(answered({ q0: { type: "noul", noul: 0.5 } })))?.["noul"]).toBe(0.5);

    expect((await first(answered({ q0: { type: "noul", noul: 0.1 } })))?.["noul"]).toBe(0.0041);

    expect(Number((await first(answered({ q0: { type: "noul", noul: 0.8 } })))?.["noul"]) > 0.95).toBe(true);

    expect(await first(answered({ q0: { type: "choice", choice: "greeting", confidence: 0.8, probabilities: { greeting: 0.6, question: 0.6 } } }), [CHOICE])).toEqual({ type: "choice", choice: "greeting", confidence: 0.8, probabilities: { greeting: 0.5, question: 0.5 } });

    expect(await first(answered({ q0: { type: "score", score: 4, confidence: 0.5, probabilities: { 0: 0.5, 1: 0.5, 2: 1 } } }), [SCORE])).toEqual({ type: "score", score: 1.25, confidence: 0.5, legend: { 0: "negative", 1: "neutral", 2: "positive" }, probabilities: { 0: 0.25, 1: 0.25, 2: 0.5 } });
  });

  it("refuses to start inside a jev-api Haiku child", async () => {
    vi.stubEnv("JEV_API_HAIKU_CHILD", "1");

    const { res, calls } = await ask(answered({ q0: { type: "noul", noul: 0.5 } }));

    expect(res).toEqual({ deny: "request: fallback: refusing to start Haiku inside a jev-api Haiku child" });
    expect(calls).toHaveLength(0);
  });
});

const node = (script: string, stdin = "", timeoutMs = 10_000, signal: AbortSignal = new AbortController().signal) => spawnClaude(["-e", script], stdin, timeoutMs, signal, process.execPath);

describe("spawnClaude (a real child: node -e)", () => {
  afterAll(stopHaiku);

  it("delivers the prompt on stdin, also one far over the argument size limit", async () => {
    const r = await node("let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',(d)=>{s+=d});process.stdin.on('end',()=>{process.stdout.write(String(s.length)+':'+s.slice(0,3))})", "abc" + "x".repeat(149_997));

    expect(r).toMatchObject({ code: 0, stdout: "150000:abc", tooLarge: false, timedOut: false, aborted: false });
  });

  it("keeps stdout of exactly 1 MiB and kills the child one byte over it", async () => {
    const at = await node(`process.stdout.write('x'.repeat(${MAX_BODY_BYTES}))`);

    expect(at.tooLarge).toBe(false);
    expect(at.stdout.length).toBe(MAX_BODY_BYTES);

    const over = await node(`process.stdout.write('x'.repeat(${MAX_BODY_BYTES + 1}))`);

    expect(over.tooLarge).toBe(true);
  });

  it("kills the child at the deadline", async () => {
    expect(await node("setInterval(()=>{},1000)", "", 100)).toMatchObject({ code: null, timedOut: true, aborted: false });
  });

  it("kills the child when the call is abandoned", async () => {
    const ctl = new AbortController();
    const pending = node("setInterval(()=>{},1000)", "", 10_000, ctl.signal);

    ctl.abort();

    expect(await pending).toMatchObject({ code: null, aborted: true, timedOut: false });
  });

  it("starts nothing for a call already abandoned", async () => {
    expect(await node("process.stdout.write('ran')", "", 10_000, AbortSignal.abort())).toMatchObject({ code: null, stdout: "", aborted: true });
  });

  it("answers ENOENT for a program that does not exist, without rejecting", async () => {
    const r = await spawnClaude(["-e", "1"], "", 10_000, new AbortController().signal, "/nonexistent/jev-api-no-such-program");

    expect(r.spawnError).toBe("ENOENT");
  });

  it("runs in one private 0700 directory per process", async () => {
    const a = await node("process.stdout.write(process.cwd())");

    const b = await node("process.stdout.write(process.cwd())");

    expect(basename(a.stdout).startsWith("jev-api-haiku-")).toBe(true);
    expect(statSync(a.stdout).mode & 0o777).toBe(0o700);
    expect(b.stdout).toBe(a.stdout);
  });

  it("drops CLAUDECODE from the child's environment and sets JEV_API_HAIKU_CHILD=1", async () => {
    vi.stubEnv("CLAUDECODE", "1");

    const r = await node("process.stdout.write(JSON.stringify({c:process.env.CLAUDECODE??null,j:process.env.JEV_API_HAIKU_CHILD??null}))");

    expect(JSON.parse(r.stdout)).toEqual({ c: null, j: "1" });
  });

  it("keeps the first 2000 characters of stderr", async () => {
    expect((await node("process.stderr.write('e'.repeat(5000))")).stderr.length).toBe(2000);
  });
});
