import type { Json } from "../shared/basics.js";
import type { Engine } from "./engine-types.js";
import { isRecord } from "./guards.js";
import { questionId, questionsBody } from "./questions.js";
import type { Question, ToolResult } from "./types.js";
import { fail, json, message } from "./util.js";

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

const HAIKU_MAX_TOKENS = 16_384;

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

function nameTokens(key: string) {
  let other = 0;

  for (let i = 0; i < key.length; i++) {
    if (key.charCodeAt(i) > 0x7f) {
      other++;
    }
  }

  return Math.ceil((key.length - other) / 3) + other;
}

function haikuTokens(questions: Array<Question>) {
  let n = 256;

  for (const q of questions) {
    n += 256;

    if (q.type === "choice") {
      let longest = 0;

      for (const key of Object.keys(q.criteria)) {
        const t = nameTokens(key);

        n += t + 12;

        longest = Math.max(longest, t);
      }

      n += longest;
    } else if (q.type === "score") {
      n += 16 * q.criteria.length;
    }
  }

  return Math.min(HAIKU_MAX_TOKENS, n);
}

/**
 * Answers the questions of one tool call with Claude Haiku instead of System One (no Jev access configured). The
 * reply must be JSON in the System One response format; anything else is an error, never a made-up answer.
 *
 * @param $ - The engine.
 * @param state - The text the questions are about.
 * @param questions - The questions, in input order.
 * @param timeoutMs - How long Haiku may take.
 * @param signal - Aborts when the call is abandoned.
 * @returns The answers as {@link ask} returns them, or an error answer.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export async function askHaiku($: Engine, state: string, questions: Array<Question>, timeoutMs: number, signal: AbortSignal): Promise<ToolResult> {
  const ids = questions.map((_, i) => questionId(i));
  const prompt = `Text:\n${state}\n\nQuestions (JSON):\n${JSON.stringify(questionsBody(questions))}`;
  let onAbort: (() => void) | undefined;

  try {
    const reply = $.model.complete({ model: HAIKU_MODEL, system: HAIKU_SYSTEM, prompt, maxTokens: haikuTokens(questions), timeoutMs }, { signal });

    // oxlint-disable-next-line landmines/no-silent-catch -- late rejection of an already answered call: only keep it from going unhandled
    reply.catch(() => undefined);

    const aborted = new Promise<"aborted">((resolve) => {
      if (signal.aborted) {
        resolve("aborted");
      } else {
        onAbort = () => resolve("aborted");

        signal.addEventListener("abort", onAbort, { once: true });
      }
    });

    const r = await Promise.race([reply, aborted]);

    if (r === "aborted") {
      return fail("the call was abandoned");
    }

    if (!r.isAnswered) {
      if (r.reason !== "aborted") {
        return fail(`fallback: ${r.reason}`);
      }

      return fail(signal.aborted ? "the call was abandoned" : `fallback: timeout after ${timeoutMs}ms`);
    }

    const body = json(r.text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, ""));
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
  } finally {
    if (onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}
