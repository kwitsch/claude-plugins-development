import { blocks } from "../text/blocks.js";

/** Code points of the stored task the judge and the deciders see. */
export const TASK_MAX = 1500;

const ANSWER_MAX = 6000;

const PARAGRAPH_CAP = 800;

const MAX_PARAGRAPHS = 40;

const FENCED = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;

const points = (text: string) => Array.from(text);

/**
 * The first `n` code points of a text (no ellipsis).
 *
 * @param text - The text.
 * @param n - The code point count, floored; below 0 counts as 0.
 * @returns The head.
 */
export const head = (text: string, n: number) => points(text).slice(0, Math.max(0, Math.floor(n))).join("");

const tail = (text: string, n: number) => (n < 1 ? "" : points(text).slice(-Math.floor(n)).join(""));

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
