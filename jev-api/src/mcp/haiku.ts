import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import type { Json } from "../shared/basics.js";
import { isRecord } from "./guards.js";
import { questionId, questionsBody } from "./questions.js";
import { cutHead } from "./size/cut.js";
import type { ClaudeRun, Question, RunClaude, ToolResult } from "./types.js";
import { fail, json, MAX_BODY_BYTES, message } from "./util.js";

const HAIKU_MODEL = "claude-haiku-5-5";

const HAIKU_SYSTEM = `You stand in for a text classifier. Answer every question about the given text and reply with JSON only (no prose, no code fence): {"answers":{"<id>":<answer>}} with one answer per question id.
An answer is, by question type:
- noul: {"type":"noul","noul":<probability 0..1 that the answer is yes>}
- choice: {"type":"choice","choice":"<exactly one option name>","confidence":<0..1>,"probabilities":{"<option>":<0..1>,...}} with every option listed
- score: {"type":"score","score":<number from 0 to levels-1, fractional between levels>,"confidence":<0..1>,"probabilities":{"0":<0..1>,"1":<0..1>,...}} with every level index listed
Calibration: be a calibrated estimator, not a cautious one. For noul use the whole range: 0.97 to 0.99 when the answer is clearly yes, 0.01 to 0.03 when it is clearly no, values in between only when the case is genuinely open. For choice and score spread the probabilities honestly over neighbouring options; a score is the probability-weighted mean of the level indexes, so it is rarely a whole number. For a score over ordered levels pick the lowest level that fully handles the case: most everyday cases sit in the lower half of the scale and the top two levels are rare, so when two neighbouring levels fit, give the lower one more weight.`;

const NOUL_STRETCH = 2.5;

/** The most characters of a state handed to Haiku: its window (200k tokens) at the worst one token per UTF-16 unit. */
export const HAIKU_MAX_CHARS = 150_000;

/** The most UTF-8 bytes of the `--json-schema` argument: one argv string is limited to 128 KiB on Linux, and CJK text takes 3 bytes per UTF-16 unit. */
const SCHEMA_MAX_BYTES = 100_000;

const STDERR_MAX_CHARS = 2000;

const REASON_MAX_CHARS = 300;

/**
 * The fixed argv of every Haiku child: print mode, the Haiku model, the JSON envelope, the calibrated system prompt, no
 * built-in tools, no MCP servers, only project settings (no user plugins), no slash commands, no session file. Never
 * `--bare` (it ignores the OAuth/keychain login). `askHaiku` appends `--json-schema` per call.
 */
export const HAIKU_ARGV_BASE: ReadonlyArray<string> = ["-p", "--model", HAIKU_MODEL, "--output-format", "json", "--system-prompt", HAIKU_SYSTEM, "--tools", "", "--strict-mcp-config", "--setting-sources", "project", "--disable-slash-commands", "--no-session-persistence"];

const UNIT = { type: "number", minimum: 0, maximum: 1 } satisfies Record<string, Json>;

const GENERIC_SCHEMA = { type: "object", properties: { answers: { type: "object" } }, required: ["answers"] } satisfies Record<string, Json>;

function isUnit(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
}

function hasProbabilities(v: unknown, keys: Array<string>): v is Record<string, number> {
  return isRecord(v) && keys.every((k) => isUnit(v[k]));
}

/**
 * Whether an answer has the fields System One's format requires for the question (no calibration, no rebuild).
 *
 * @param q - The question.
 * @param a - The answer.
 * @returns True when the answer fits the question.
 */
export function hasAnswerShape(q: Question, a: Record<string, Json>) {
  if (a["type"] !== q.type) {
    return false;
  }

  if (q.type === "noul") {
    return isUnit(a["noul"]);
  }

  if (!isUnit(a["confidence"])) {
    return false;
  }

  if (q.type === "choice") {
    const options = Object.keys(q.criteria);

    return typeof a["choice"] === "string" && options.includes(a["choice"]) && hasProbabilities(a["probabilities"], options);
  }

  const score = a["score"];

  return typeof score === "number" && Number.isFinite(score) && score >= 0 && score <= q.criteria.length - 1 && hasProbabilities(a["probabilities"], q.criteria.map((_, i) => String(i)));
}

function stretch(p: number) {
  const c = Math.min(Math.max(p, 0.001), 0.999);

  return 1 / (1 + Math.exp(-NOUL_STRETCH * Math.log(c / (1 - c))));
}

function round4(v: number) {
  return Math.round(v * 10_000) / 10_000;
}

function checkAnswer(q: Question, a: unknown) {
  if (!isRecord(a) || a["type"] !== q.type) {
    return undefined;
  }

  if (q.type === "noul") {
    return isUnit(a["noul"]) ? { type: "noul", noul: round4(stretch(a["noul"])) } : undefined;
  }

  const { confidence, probabilities } = a;

  if (!isUnit(confidence)) {
    return undefined;
  }

  if (q.type === "choice") {
    const options = Object.keys(q.criteria);
    const picked = a["choice"];

    if (typeof picked !== "string" || !options.includes(picked) || !hasProbabilities(probabilities, options)) {
      return undefined;
    }

    const sum = options.reduce((t, o) => t + probabilities[o], 0);

    if (!(sum > 0)) {
      return undefined;
    }

    return { type: "choice", choice: picked, confidence, probabilities: Object.fromEntries(options.map((o) => [o, round4(probabilities[o] / sum)])) };
  }

  const levels = q.criteria.map((_, i) => String(i));

  if (!hasProbabilities(probabilities, levels)) {
    return undefined;
  }

  const total = levels.reduce((sum, l) => sum + probabilities[l], 0);

  if (!(total > 0)) {
    return undefined;
  }

  const normalized = levels.map((l) => probabilities[l] / total);
  const mean = normalized.reduce((sum, p, i) => sum + i * p, 0);

  return { type: "score", score: round4(mean), confidence, legend: Object.fromEntries(q.criteria.map((l, i) => [i, l])), probabilities: Object.fromEntries(levels.map((l, i) => [l, round4(normalized[i])])) };
}

function noulSchema() {
  return { type: "object", properties: { type: { const: "noul" }, noul: UNIT }, required: ["type", "noul"] } satisfies Record<string, Json>;
}

function probabilitiesSchema(keys: Array<string>) {
  return { type: "object", properties: Object.fromEntries(keys.map((k) => [k, UNIT])), required: keys } satisfies Record<string, Json>;
}

function choiceSchema(options: Array<string>) {
  return {
    type: "object",
    properties: { type: { const: "choice" }, choice: { type: "string", enum: options }, confidence: UNIT, probabilities: probabilitiesSchema(options) },
    required: ["type", "choice", "confidence", "probabilities"],
  } satisfies Record<string, Json>;
}

function scoreSchema(levels: number) {
  return {
    type: "object",
    properties: { type: { const: "score" }, score: { type: "number", minimum: 0, maximum: levels - 1 }, confidence: UNIT, probabilities: probabilitiesSchema(Array.from({ length: levels }, (_, i) => String(i))) },
    required: ["type", "score", "confidence", "probabilities"],
  } satisfies Record<string, Json>;
}

function answerSchema(q: Question) {
  if (q.type === "noul") {
    return noulSchema();
  }

  return q.type === "choice" ? choiceSchema(Object.keys(q.criteria)) : scoreSchema(q.criteria.length);
}

/**
 * The `--json-schema` of one call: `{ answers: { q0: ..., q1: ... } }` with one exact schema per question; above
 * {@link SCHEMA_MAX_BYTES} UTF-8 bytes a generic `{ answers: object }` schema (`checkAnswer` still enforces the shape).
 *
 * @param questions - The questions, in input order.
 * @returns The JSON schema.
 */
export function haikuSchema(questions: Array<Question>) {
  const ids = questions.map((_, i) => questionId(i));

  const schema = {
    type: "object",
    properties: { answers: { type: "object", properties: Object.fromEntries(questions.map((q, i) => [questionId(i), answerSchema(q)])), required: ids, additionalProperties: false } },
    required: ["answers"],
    additionalProperties: false,
  } satisfies Record<string, Json>;

  return Buffer.byteLength(JSON.stringify(schema), "utf8") > SCHEMA_MAX_BYTES ? GENERIC_SCHEMA : schema;
}

let haikuDir: string | undefined;

const running = new Set<ChildProcess>();

/** Kills every running `claude -p` child and removes the private directory; for the exit and signal handlers. */
export function stopHaiku() {
  for (const child of running) {
    child.kill("SIGKILL");
  }

  running.clear();

  if (haikuDir !== undefined) {
    rmSync(haikuDir, { recursive: true, force: true });

    haikuDir = undefined;
  }
}

function privateDir() {
  if (haikuDir === undefined) {
    const dir = mkdtempSync(join(tmpdir(), "jev-api-haiku-"));

    haikuDir = dir;

    process.once("exit", stopHaiku);
  }

  return haikuDir;
}

/**
 * Runs one `claude -p` child: a private 0700 working directory (made once per process), the prompt on stdin, an
 * environment without `CLAUDECODE` and with `JEV_API_HAIKU_CHILD=1`, killed (SIGKILL) at `timeoutMs` or when `signal`
 * aborts, stdout capped at {@link MAX_BODY_BYTES}, stderr kept up to 2000 characters. Never rejects.
 *
 * @param argv - The arguments after the program.
 * @param stdin - The prompt.
 * @param timeoutMs - The deadline.
 * @param signal - Aborts when the call is abandoned.
 * @param program - The program; `claude` from PATH (tests pass `process.execPath`).
 * @returns What the child came to.
 */
export function spawnClaude(argv: Array<string>, stdin: string, timeoutMs: number, signal: AbortSignal, program = "claude") {
  return new Promise<ClaudeRun>((resolve) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const both = AbortSignal.any([timeout, signal]);
    const out: Array<Buffer> = [];
    let outBytes = 0;
    let stderr = "";
    let tooLarge = false;
    let settled = false;

    const finish = (code: number | null, spawnError?: string) => {
      if (settled) {
        return;
      }

      settled = true;

      const run: ClaudeRun = { code, stdout: Buffer.concat(out).toString("utf8"), stderr, tooLarge, timedOut: !signal.aborted && timeout.aborted, aborted: signal.aborted };

      if (spawnError !== undefined) {
        run.spawnError = spawnError;
      }

      resolve(run);
    };

    if (both.aborted) {
      finish(null);

      return;
    }

    let child: ChildProcess;

    try {
      const env: NodeJS.ProcessEnv = { ...process.env, JEV_API_HAIKU_CHILD: "1" };

      Reflect.deleteProperty(env, "CLAUDECODE");

      child = spawn(program, argv, { cwd: privateDir(), env, stdio: ["pipe", "pipe", "pipe"], signal: both, killSignal: "SIGKILL" });
    } catch (error) {
      finish(null, message(error));

      return;
    }

    running.add(child);
    child.once("close", () => running.delete(child));

    child.stdout?.on("data", (chunk: Buffer) => {
      outBytes += chunk.length;

      if (outBytes > MAX_BODY_BYTES) {
        if (!tooLarge) {
          tooLarge = true;

          child.kill("SIGKILL");
        }

        return;
      }

      out.push(chunk);
    });

    child.stderr?.setEncoding("utf8");

    child.stderr?.on("data", (chunk: string) => {
      if (stderr.length < STDERR_MAX_CHARS) {
        stderr = cutHead(stderr + chunk, STDERR_MAX_CHARS);
      }
    });

    child.stdin?.on("error", () => {
      if (stderr === "") {
        stderr = "the child closed its input before reading the prompt";
      }
    });

    child.stdin?.end(stdin);

    child.on("error", (error: NodeJS.ErrnoException) => {
      if (error.name === "AbortError") {
        return;
      }

      finish(null, typeof error.code === "string" ? error.code : message(error));
    });

    child.on("close", (code: number | null) => {
      finish(code);
    });
  });
}

/**
 * Answers the questions of one call with Claude Haiku in a `claude -p` child (no Jev access configured, or a Jev HTTP
 * error taken over). The reply is checked against the call's JSON schema by the CLI and again by `checkAnswer`;
 * anything else is an error, never a made-up answer. Every error text starts with `fallback: `, except an abandoned
 * call, which answers `the call was abandoned`.
 *
 * @param runClaude - Runs the child (`spawnClaude`; tests pass a double).
 * @param state - The text the questions are about.
 * @param questions - The questions, in input order.
 * @param timeoutMs - How long Haiku may take.
 * @param signal - Aborts when the call is abandoned.
 * @returns The answers as a JSON array in question order, or an error answer.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export async function askHaiku(runClaude: RunClaude, state: string, questions: Array<Question>, timeoutMs: number, signal: AbortSignal): Promise<ToolResult> {
  if (process.env["JEV_API_HAIKU_CHILD"]) {
    return fail("fallback: refusing to start Haiku inside a jev-api Haiku child");
  }

  const ids = questions.map((_, i) => questionId(i));
  const prompt = `Text:\n${state}\n\nQuestions (JSON):\n${JSON.stringify(questionsBody(questions))}`;

  try {
    const run = await runClaude([...HAIKU_ARGV_BASE, "--json-schema", JSON.stringify(haikuSchema(questions))], prompt, timeoutMs, signal);

    if (run.aborted) {
      return fail("the call was abandoned");
    }

    if (run.timedOut) {
      return fail(`fallback: timeout after ${timeoutMs}ms`);
    }

    if (run.spawnError !== undefined) {
      return fail(run.spawnError === "ENOENT" ? "fallback: claude CLI not found on PATH" : `fallback: ${run.spawnError}`);
    }

    if (run.tooLarge) {
      return fail("fallback: Haiku's reply was too large");
    }

    const envelope = json(run.stdout);

    if (!isRecord(envelope)) {
      return fail(run.code === 0 ? "fallback: claude's output was not JSON" : `fallback: claude exited ${String(run.code)}: ${cutHead(run.stderr.trim(), REASON_MAX_CHARS)}`);
    }

    const result = envelope["result"];
    const resultText = typeof result === "string" ? result : JSON.stringify(result ?? null);

    if (envelope["is_error"] === true) {
      return fail(`fallback: ${cutHead(resultText, REASON_MAX_CHARS)}`);
    }

    const structured = envelope["structured_output"];
    const body = isRecord(structured) ? structured : json(resultText.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, ""));
    const answers = isRecord(body) ? body["answers"] : undefined;
    const list: Array<NonNullable<ReturnType<typeof checkAnswer>>> = [];

    for (const [i, q] of questions.entries()) {
      const answer = checkAnswer(q, isRecord(answers) ? answers[ids[i]] : undefined);

      if (answer === undefined) {
        return fail(`fallback: Haiku's reply had no valid ${q.type} answer for questions[${i}]`);
      }

      list.push(answer);
    }

    return { result: JSON.stringify(list) };
  } catch (error) {
    return fail(`fallback: ${message(error)}`);
  }
}
