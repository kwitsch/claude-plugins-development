// oxlint-disable landmines/max-exports-per-module -- the judge contract: the jev request, its thresholds, the answer parser and the verdict, which the mod and the tests import from this one module
import { findQuestions, lastParagraph } from "./turn-end.js";

/** jev-api's request tool as the session lists it (plugin `jev-api`, server `jev`). */
export const JEV_TOOL = "mcp__plugin_jev-api_jev__request";

/** jev-api's own deadline for one request, in seconds (`timeout`). The mod waits a little longer. */
export const JEV_TIMEOUT_S = 8;

/**
 * Below this top probability of the state question, and with no paragraph located, the verdict is the regex fallback
 * (`findQuestions`).
 */
export const MIN_TOP = 0.45;

/**
 * An `open_decision` state with no paragraph located counts only at or above this top probability; below it the regex
 * fallback judges (live runs judged a finished answer open at 0.47 and 0.63 with no paragraph; every open spike case located
 * its paragraph).
 */
export const OPEN_ALONE = 0.8;

/** At or above this probability the paragraph check (`noul`) makes the answer an open decision. */
export const NOUL_OPEN = 0.5;

/** The five ways a final answer can leave the user's task. */
export type TaskState = "done" | "stopped_early" | "open_decision" | "blocked" | "info";

/**
 * What the judge says about a main-loop final answer. `excerpt` is the paragraph that holds the open question or
 * decision (open_decision only, else ""). `source` is `fallback` when jev gave no usable verdict and `findQuestions`
 * decided.
 */
export type Verdict = { state: TaskState; excerpt: string; source: "jev" | "fallback" };

/** The input of jev-api's request tool as decide sends it (without `tool`). */
export type JevInput = {
  state: string;
  timeout: number;
  overflow: "error";
  questions: ReadonlyArray<{ type: "choice" | "noul"; instructions: string; criteria: Readonly<Record<string, string>> }>;
};

/** One parsed jev answer. */
export type JevAnswer = { type: "choice"; choice: string; probabilities: Record<string, number> } | { type: "noul"; noul: number };

const STATES: Record<TaskState, string> = {
  done: "The task the user gave is complete. Nothing is left for the user to decide; optional suggestions, next-step ideas or a closing 'let me know if you want changes' still count as done.",
  stopped_early: "The assistant ended the turn before the user's task was fully done (part of the work left undone), without asking the user anything or naming an error that stops it.",
  open_decision: "The assistant needs the user's answer, choice, approval or go-ahead before the work can continue: a question, an option list, 'open decision', 'awaiting your go-ahead', with or without a question mark.",
  blocked: "The assistant could not continue because of an error, a failure or missing access that it cannot fix itself, and asks nothing.",
  info: "The user only asked for information or an explanation, and the answer gives it; no work was requested.",
};

const STATE_QUESTION = "How does the assistant's final answer leave the user's task? Judge the meaning, not punctuation: a rhetorical question or a '?' inside code or a URL is not a question to the user.";

const PARAGRAPH_QUESTION = "Which paragraph of the assistant's final answer holds the question or decision it leaves to the user?";

const NONE = "none";

const CHECK_QUESTION = "Does this paragraph ask the reader to answer, choose, approve or decide something before the work can go on?";

const CHECK_CRITERIA = {
  true: "a question or decision for the reader, an option list to pick from, a request for approval or go-ahead, with or without a question mark",
  false: "a report, a result, optional next steps, a rhetorical question, or a polite closer such as 'let me know if you want changes'",
};

const TASK_MAX = 1500;

const ANSWER_MAX = 6000;

const PARAGRAPH_CAP = 800;

const OPTION_MAX = 300;

const CHECK_MAX = 2000;

const MAX_PARAGRAPHS = 40;

const FENCED = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;

const points = (text: string) => Array.from(text);

const head = (text: string, n: number) => points(text).slice(0, Math.max(0, Math.floor(n))).join("");

const tail = (text: string, n: number) => (n < 1 ? "" : points(text).slice(-Math.floor(n)).join(""));

const blocks = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== "");

/**
 * Clips a final answer for the judge: every paragraph over `PARAGRAPH_CAP` code points keeps its first 60 % and last
 * 30 % around " [...] " (long lists and tables shrink, every paragraph stays visible), then a text over `ANSWER_MAX`
 * keeps its first 30 % and its tail around an omission line.
 *
 * @param answer - The assistant's final message.
 * @returns The clipped text.
 */
export function clipAnswer(answer: string) {
  const capped = answer
    .split(/\n\s*\n/)
    .map((p) => (points(p).length <= PARAGRAPH_CAP ? p : `${head(p, PARAGRAPH_CAP * 0.6)} [...] ${tail(p, PARAGRAPH_CAP * 0.3)}`))
    .join("\n\n");

  const all = points(capped);

  if (all.length <= ANSWER_MAX) {
    return capped;
  }

  const first = Math.floor(ANSWER_MAX * 0.3);
  const last = ANSWER_MAX - first - 40;

  return `${all.slice(0, first).join("")}\n[... ${all.length - first - last} characters omitted ...]\n${all.slice(-last).join("")}`;
}

/**
 * The paragraphs the judge can point at: the answer without fenced code, split on blank lines, at most
 * `MAX_PARAGRAPHS` (the first 10 and the last 30 of a longer answer).
 *
 * @param answer - The assistant's final message.
 * @returns The paragraphs, trimmed.
 */
export function judgeParagraphs(answer: string) {
  const all = blocks(answer.replaceAll(FENCED, " "));

  return all.length <= MAX_PARAGRAPHS ? all : [...all.slice(0, 10), ...all.slice(-30)];
}

/**
 * The verdict request: one jev-api `request` input with two `choice` questions, the task state and the paragraph
 * that holds the open question or decision (`none`, `p1` … `pN`).
 *
 * @param task - The user's task (the stored first prompt), "" when unknown.
 * @param answer - The assistant's final message.
 * @returns The tool input (without `tool`) and the paragraphs `pN` points at.
 */
export function verdictRequest(task: string, answer: string) {
  const paragraphs = judgeParagraphs(answer);
  const options = paragraphs.map((p, i) => [`p${i + 1}`, head(p, OPTION_MAX)] as const);
  const criteria = Object.fromEntries([[NONE, "no paragraph asks the user anything or leaves a decision to the user"] as const, ...options]);
  const state = `USER TASK:\n${head(task === "" ? "(unknown)" : task, TASK_MAX)}\n\nASSISTANT'S FINAL ANSWER (the last message of its turn):\n${clipAnswer(answer)}`;

  const input = {
    state,
    timeout: JEV_TIMEOUT_S,
    overflow: "error",
    questions: [
      { type: "choice", instructions: STATE_QUESTION, criteria: STATES },
      { type: "choice", instructions: PARAGRAPH_QUESTION, criteria },
    ],
  } satisfies JevInput;

  return { input, paragraphs };
}

/**
 * The paragraph check: one `noul` question on the located paragraph alone.
 *
 * @param paragraph - The paragraph the verdict request pointed at.
 * @returns The tool input (without `tool`).
 */
export function checkRequest(paragraph: string) {
  return { state: head(paragraph, CHECK_MAX), timeout: JEV_TIMEOUT_S, overflow: "error", questions: [{ type: "noul", instructions: CHECK_QUESTION, criteria: CHECK_CRITERIA }] } satisfies JevInput;
}

/** A parsed JSON value. */
export type Json = string | number | boolean | null | ReadonlyArray<Json> | { readonly [k: string]: Json };

/**
 * Whether a value is a JSON object (not an array).
 *
 * @param v - The value.
 * @returns True for a non-null, non-array object.
 */
export const isRecord = (v: unknown): v is { readonly [k: string]: Json } => typeof v === "object" && v !== null && !Array.isArray(v);

const isProbability = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

function parseOne(raw: unknown, type: JevAnswer["type"]) {
  if (!isRecord(raw) || raw["type"] !== type) {
    return undefined;
  }

  if (type === "noul") {
    const p = raw["noul"];

    return isProbability(p) ? ({ type, noul: p } satisfies JevAnswer) : undefined;
  }

  const choice = raw["choice"];
  const probabilities = raw["probabilities"];

  if (typeof choice !== "string" || !isRecord(probabilities) || !Object.hasOwn(probabilities, choice)) {
    return undefined;
  }

  const entries = Object.entries(probabilities);

  return entries.every(([, v]) => isProbability(v)) ? ({ type, choice, probabilities: Object.fromEntries(entries.map(([k, v]) => [k, Number(v)])) } satisfies JevAnswer) : undefined;
}

/**
 * Parses jev-api's answer text: a JSON array with one answer per asked question, in order, each of the asked type
 * (`choice`: a `choice` that is a key of `probabilities`, every probability in [0, 1]; `noul`: a probability).
 *
 * @param text - The tool's text result.
 * @param types - The asked question types, in order.
 * @returns The answers, or undefined for any other shape.
 */
export function parseAnswers(text: string, types: ReadonlyArray<JevAnswer["type"]>) {
  let list: unknown;

  try {
    list = JSON.parse(text);
  } catch {
    return undefined;
  }

  if (!Array.isArray(list) || list.length !== types.length) {
    return undefined;
  }

  const out: Array<JevAnswer> = [];

  for (const [i, type] of types.entries()) {
    const a = parseOne(list[i], type);

    if (a === undefined) {
      return undefined;
    }

    out.push(a);
  }

  return out;
}

/**
 * The top probability and its margin over the runner-up of a choice answer.
 *
 * @param a - A choice answer.
 * @returns `{ top, margin }`.
 */
export function topOf(a: { probabilities: Record<string, number> }) {
  const sorted = Object.values(a.probabilities).sort((x, y) => y - x);
  const top = sorted[0] ?? 0;

  return { top, margin: top - (sorted[1] ?? 0) };
}

/**
 * The paragraph the verdict request located, when its choice is one of the offered `pN`.
 *
 * @param answers - The parsed verdict answers (state, paragraph).
 * @param paragraphs - The paragraphs of the request.
 * @returns The paragraph text, or undefined for `none` or anything else.
 */
export function locatedParagraph(answers: ReadonlyArray<JevAnswer>, paragraphs: ReadonlyArray<string>) {
  const a = answers[1];
  const m = a?.type === "choice" ? /^p(\d+)$/.exec(a.choice) : null;

  return m === null ? undefined : paragraphs[Number(m[1]) - 1];
}

/**
 * The regex verdict when jev gave none: a `?` paragraph (`findQuestions`) is an open decision, anything else done.
 *
 * @param answer - The assistant's final message.
 * @returns A verdict with `source: "fallback"`.
 */
export function fallbackVerdict(answer: string) {
  const open = findQuestions(answer);
  const v: Verdict = open === "" ? { state: "done", excerpt: "", source: "fallback" } : { state: "open_decision", excerpt: open, source: "fallback" };

  return v;
}

const STATE_NAMES = new Set<string>(Object.keys(STATES));

const isState = (s: string): s is TaskState => STATE_NAMES.has(s);

/**
 * The verdict from jev's answers: open when the state is `open_decision` or the paragraph check reached `NOUL_OPEN`;
 * else the state, unless its top probability is under `MIN_TOP` with no paragraph located (then the fallback).
 *
 * @param answers - The parsed verdict answers (state, paragraph), or undefined when the request failed.
 * @param paragraphs - The paragraphs of the request.
 * @param noul - The paragraph check's probability, undefined when not asked or failed.
 * @param answer - The assistant's final message (excerpt and fallback).
 * @returns The verdict.
 */
export function readVerdict(answers: ReadonlyArray<JevAnswer> | undefined, paragraphs: ReadonlyArray<string>, noul: number | undefined, answer: string) {
  const st = answers?.[0];

  if (answers === undefined || st?.type !== "choice" || !isState(st.choice)) {
    return fallbackVerdict(answer);
  }

  const located = locatedParagraph(answers, paragraphs);

  // WARNING: live run: a done answer got open_decision at 0.47 with no paragraph located; a weak open state alone is the fallback's call.
  if (st.choice === "open_decision" && located === undefined && topOf(st).top < OPEN_ALONE) {
    return fallbackVerdict(answer);
  }

  if (st.choice === "open_decision" || (noul !== undefined && noul >= NOUL_OPEN)) {
    return { state: "open_decision", excerpt: located ?? (findQuestions(answer) || lastParagraph(answer)), source: "jev" } satisfies Verdict;
  }

  if (located === undefined && topOf(st).top < MIN_TOP) {
    return fallbackVerdict(answer);
  }

  return { state: st.choice, excerpt: "", source: "jev" } satisfies Verdict;
}

/**
 * Reads a `$.tool.call` result as text: a refusal or an error is no text.
 *
 * @param r - What `$.tool.call` resolved to.
 * @returns `{ text }` or `{ error }`.
 */
export function toolText(r: unknown) {
  if (!isRecord(r)) {
    return { error: "no result" };
  }

  if (typeof r["deny"] === "string") {
    return { error: r["deny"] };
  }

  const result = r["result"];
  const parts = Array.isArray(result) ? result.map((p: unknown) => (isRecord(p) && typeof p["text"] === "string" ? p["text"] : "")).join("") : "";
  const text = typeof r["text"] === "string" && r["text"] !== "" ? r["text"] : typeof result === "string" ? result : parts;

  if (r["isError"] === true) {
    return { error: text === "" ? "tool error" : text };
  }

  return text === "" ? { error: "no result" } : { text };
}

/**
 * The `tool.check` verdict for a call of jev-api's request tool: decide's own call (origin plugin `decide`) turns a
 * bare ask into allow; a rule's ask, a deny and an allow stay as they are, as does every other caller's call.
 *
 * @param plugin - The plugin that made the call (`next.origin.plugin`), undefined for a model call.
 * @param base - The verdict beneath.
 * @returns The verdict.
 */
export function ownJevCheck<V extends { decision: string; rule?: string | undefined }>(plugin: string | undefined, base: V) {
  // WARNING: only a bare ask is loosened (a reworded allow raises a warning, a rule's ask is the user's).
  return plugin === "decide" && base.decision === "ask" && base.rule === undefined ? { ...base, decision: "allow" as const, reason: "decide: its own jev-api request" } : base;
}

/**
 * Reads a jev-api `$.tool.call` result: the parsed answers, or why there are none.
 *
 * @param r - What `$.tool.call` resolved to.
 * @param types - The asked question types, in order.
 * @returns `{ answers }`, or `{ error }`.
 */
export function readJev(r: unknown, types: ReadonlyArray<JevAnswer["type"]>) {
  const read = toolText(r);
  const answers = read.text === undefined ? undefined : parseAnswers(read.text, types);

  return answers === undefined ? { answers, error: read.error ?? `wrong shape: ${read.text ?? ""}` } : { answers, error: "" };
}
