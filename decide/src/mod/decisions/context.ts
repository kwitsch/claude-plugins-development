import { TASK_MAX } from "../judge/excerpt.js";
import { optionText } from "../questions/options.js";
import type { OpenQuestion } from "../questions/options.js";
import { cut } from "../text/chars.js";

/** One decision: the question, the answer handed back, and who decided. */
export type Decision = { question: string; answer: string; by: string };

/** Code points of the open paragraph the deciders see. */
export const EXCERPT_MAX = 3000;

/**
 * The key of an option in the tier 0 and tier 1 requests.
 *
 * @param i - The option's index.
 * @returns `o1` … `o4`.
 */
export const optionKey = (i: number) => `o${i + 1}`;

/**
 * The answer an option key stands for.
 *
 * @param q - The question.
 * @param key - The picked key.
 * @returns The option's text, or undefined for a key the question did not offer.
 */
export function answerByKey(q: OpenQuestion, key: string | undefined) {
  const o = q.options.find((_, i) => optionKey(i) === key);

  return o === undefined ? undefined : optionText(o);
}

/**
 * The context tiers 0 and 1 decide on: the task and the open paragraph, both cut.
 *
 * @param task - The user's task, "" when unknown.
 * @param excerpt - The located paragraph.
 * @returns The context text.
 */
export const decisionContext = (task: string, excerpt: string) => `USER TASK:\n${cut(task === "" ? "(unknown)" : task, TASK_MAX)}\n\nTHE OPEN POINT IN THE ASSISTANT'S LAST ANSWER:\n${cut(excerpt, EXCERPT_MAX)}`;
