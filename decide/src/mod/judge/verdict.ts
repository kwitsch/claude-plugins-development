import type { JevAnswer } from "../jev/answer.js";
import { findQuestions, lastParagraph } from "../text/prose.js";
import { isTaskState } from "./request.js";
import type { TaskState } from "./request.js";

/**
 * Below this top probability of the state question, and with no paragraph located, the verdict is the regex fallback
 * (`findQuestions`).
 */
export const MIN_TOP = 0.45;

/** At or above this probability the paragraph check (`noul`) makes the answer an open decision. */
export const NOUL_OPEN = 0.5;

/**
 * What the judge says about a main-loop final answer. `excerpt` is the paragraph that holds the open question or
 * decision (open_decision only, else ""). `source` is `fallback` when jev gave no usable verdict and `findQuestions`
 * decided, `marker` for a decision hand-off (`handoffVerdict`, no model asked).
 */
export type Verdict = { state: TaskState; excerpt: string; source: "jev" | "fallback" | "marker" };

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

  return { state: open === "" ? "done" : "open_decision", excerpt: open, source: "fallback" } satisfies Verdict;
}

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

  if (answers === undefined || st?.type !== "choice" || !isTaskState(st.choice)) {
    return fallbackVerdict(answer);
  }

  const located = locatedParagraph(answers, paragraphs);

  if (st.choice === "open_decision" || (noul !== undefined && noul >= NOUL_OPEN)) {
    return { state: "open_decision", excerpt: located ?? (findQuestions(answer) || lastParagraph(answer)), source: "jev" } satisfies Verdict;
  }

  const own = st.probabilities[st.choice] ?? 0;
  const highest = Object.values(st.probabilities).every((v) => v <= own);

  if (located === undefined && (own < MIN_TOP || !highest)) {
    return fallbackVerdict(answer);
  }

  return { state: st.choice, excerpt: "", source: "jev" } satisfies Verdict;
}
