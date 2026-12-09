import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { messageOf } from "../shared/basics.js";
import type { Json } from "../shared/basics.js";
import { findClaude } from "./claude-path.js";
import { isRecord, isUnit } from "./guards.js";
import { questionId, questionsBody } from "./questions.js";
import { cutHead } from "./size/cut.js";
import type { Question, RunHaiku, ToolResult } from "./types.js";
import { fail, stopped } from "./util.js";
import { loadAi, loadClaudeCode, z } from "./vendor.js";

const HAIKU_MODEL = "claude-haiku-5-5";
const SCHEMA_MAX_BYTES = 100_000;
const REASON_MAX_CHARS = 1000;

const HAIKU_SYSTEM = `You stand in for a text classifier. Answer every question about the given text and reply with JSON only (no prose, no code fence): {"answers":{"<id>":<answer>}} with one answer per question id.
An answer is, by question type:
- noul: {"type":"noul","noul":<probability 0..1 that the answer is yes>}
- choice: {"type":"choice","choice":"<exactly one option name>","confidence":<0..1>,"probabilities":{"<option>":<0..1>,...}} with every option listed
- score: {"type":"score","score":<number from 0 to levels-1, fractional between levels>,"confidence":<0..1>,"probabilities":{"0":<0..1>,"1":<0..1>,...}} with every level index listed
Calibration: be a calibrated estimator, not a cautious one. For noul use the whole range: 0.97 to 0.99 when the answer is clearly yes, 0.01 to 0.03 when it is clearly no, values in between only when the case is genuinely open. For choice and score spread the probabilities honestly over neighbouring options; a score is the probability-weighted mean of the level indexes, so it is rarely a whole number. For a score over ordered levels pick the lowest level that fully handles the case: most everyday cases sit in the lower half of the scale and the top two levels are rare, so when two neighbouring levels fit, give the lower one more weight.`;

const NOUL_STRETCH = 2.5;
const GENERIC_SCHEMA = z.object({ answers: z.record(z.string(), z.record(z.string(), z.json())) });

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

const unitSchema = z.number().min(0).max(1);

function probabilitiesSchema(keys: Array<string>) {
  return z.object(Object.fromEntries(keys.map((key) => [key, unitSchema]))).strict();
}

function answerSchema(q: Question) {
  if (q.type === "noul") {
    return z.object({ type: z.literal("noul"), noul: unitSchema }).strict();
  }

  if (q.type === "choice") {
    const options = Object.keys(q.criteria);
    const choice = z.enum(Object.fromEntries(options.map((option) => [option, option])));

    return z.object({ type: z.literal("choice"), choice, confidence: unitSchema, probabilities: probabilitiesSchema(options) }).strict();
  }

  return z.object({
    type: z.literal("score"),
    score: z.number().min(0).max(q.criteria.length - 1),
    confidence: unitSchema,
    probabilities: probabilitiesSchema(q.criteria.map((_, i) => String(i))),
  }).strict();
}

/**
 * The structured-output schema: exact (every question required, additional keys rejected) unless its JSON text exceeds
 * {@link SCHEMA_MAX_BYTES}, then a generic `{ answers: record }` schema (`checkAnswer` still validates every answer).
 *
 * @param questions - The questions, in input order.
 * @returns The schema for the generated `answers` object.
 */
export function haikuSchema(questions: Array<Question>) {
  const exact = z.object({ answers: z.object(Object.fromEntries(questions.map((q, i) => [questionId(i), answerSchema(q)]))).strict() }).strict();

  if (Buffer.byteLength(JSON.stringify(z.toJSONSchema(exact)), "utf8") <= SCHEMA_MAX_BYTES) {
    return exact;
  }

  return GENERIC_SCHEMA;
}

const haikuDirs = new Set<string>();
const haikuChildren = new Set<ChildProcess>();
let exitCleanupRegistered = false;

function removeDir(dir: string) {
  try {
    rmSync(dir, { recursive: true, force: true });

    haikuDirs.delete(dir);
  } catch {
  }
}

/** Kills every live Haiku child and removes every private generation directory, including on process shutdown. */
export function stopHaiku() {
  for (const child of haikuChildren) {
    child.kill("SIGKILL");
  }

  haikuChildren.clear();

  for (const dir of haikuDirs) {
    removeDir(dir);
  }
}

type SpawnArgs = { command: string; args: Array<string>; cwd?: string | undefined; env: Record<string, string | undefined>; signal: AbortSignal };

/**
 * Runs one structured generation through Claude Code's AI SDK provider in a private, settings-free working directory.
 *
 * @param prompt - The state and questions.
 * @param schema - The answer schema.
 * @param _timeoutMs - Informational: the deadline is already part of `signal`.
 * @param signal - Aborts when the request is cancelled or reaches its deadline.
 * @returns The validated structured output.
 */
export async function generateClaude(prompt: string, schema: z.ZodType, _timeoutMs: number, signal: AbortSignal) {
  const cwd = mkdtempSync(join(tmpdir(), "jev-api-haiku-"));

  haikuDirs.add(cwd);

  if (!exitCleanupRegistered) {
    exitCleanupRegistered = true;

    process.once("exit", stopHaiku);
  }

  const claude = findClaude(process.env);

  try {
    const [{ generateText, Output }, { createClaudeCode }] = await Promise.all([loadAi(), loadClaudeCode()]);

    Reflect.set(globalThis, "AI_SDK_LOG_WARNINGS", false);

    const provider = createClaudeCode({
      defaultSettings: {
        logger: false,
        cwd,
        env: { CLAUDECODE: undefined, JEV_API_HAIKU_CHILD: "1" },
        settingSources: [],
        tools: [],
        strictMcpConfig: true,
        systemPrompt: HAIKU_SYSTEM,
        pathToClaudeCodeExecutable: claude,
        sdkOptions: { persistSession: false },
        spawnClaudeCodeProcess: (options: SpawnArgs) => {
          const child = spawn(options.command, options.args, { cwd: options.cwd, env: options.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, signal: options.signal });

          haikuChildren.add(child);

          // WARNING: the SDK reads stderr only for a child it spawns itself; an unread pipe blocks the child at 64 KiB, so drain it.
          child.stderr?.resume();

          child.once("exit", () => haikuChildren.delete(child));

          return child;
        },
      },
    });

    const { output } = await generateText({ model: provider(HAIKU_MODEL), prompt, output: Output.object({ schema }), abortSignal: signal, maxRetries: 0 });

    return GENERIC_SCHEMA.parse(output);
  } catch (error) {
    if (claude === undefined && !signal.aborted && /not found|ENOENT/i.test(messageOf(error))) {
      throw new Error(`claude CLI not found on PATH or CLAUDE_CODE_EXECPATH (${messageOf(error)})`, { cause: error });
    }

    throw error;
  } finally {
    removeDir(cwd);
  }
}

function abortion(signal: AbortSignal) {
  return new Promise<undefined>((resolve) => {
    if (signal.aborted) {
      resolve(undefined);
    } else {
      signal.addEventListener("abort", () => resolve(undefined), { once: true });
    }
  });
}

/**
 * Answers a call with Claude Haiku through the Claude Code AI SDK provider.
 *
 * @param runHaiku - The structured generator (`generateClaude`; tests pass a double).
 * @param state - The text the questions are about.
 * @param questions - The questions, in input order.
 * @param timeoutMs - How long Haiku may take.
 * @param signal - Aborts when the call is abandoned.
 * @returns The answers as a JSON array in question order, or an error answer.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export async function askHaiku(runHaiku: RunHaiku, state: string, questions: Array<Question>, timeoutMs: number, signal: AbortSignal): Promise<ToolResult> {
  if (process.env["JEV_API_HAIKU_CHILD"]) {
    return fail("fallback: refusing to start Haiku inside a jev-api Haiku child");
  }

  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = AbortSignal.any([timeout, signal]);
  const ids = questions.map((_, i) => questionId(i));
  const prompt = `Text:\n${state}\n\nQuestions (JSON):\n${JSON.stringify(questionsBody(questions))}`;

  try {
    const output = await Promise.race([runHaiku(prompt, haikuSchema(questions), timeoutMs, combined), abortion(combined)]);

    const stop = stopped(signal, timeout, timeoutMs, "fallback: ");

    if (stop) {
      return stop;
    }

    const answers = isRecord(output) ? output["answers"] : undefined;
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
    return stopped(signal, timeout, timeoutMs, "fallback: ") ?? fail(`fallback: ${cutHead(messageOf(error), REASON_MAX_CHARS)}`);
  }
}
