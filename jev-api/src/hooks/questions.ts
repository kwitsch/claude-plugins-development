import type { Question } from "./types.js";

/**
 * The questions as the request body carries them: keyed `q0`, `q1`, ... by index.
 *
 * @param questions - The questions, in input order.
 * @returns The `questions` object of the request body (the answers come back under the same keys).
 */
export function questionsBody(questions: Array<Question>) {
  return Object.fromEntries(questions.map((q, i) => [questionId(i), q]));
}

/**
 * The key of question `i` in the request and of its answer in the response.
 *
 * @param i - The question's index.
 * @returns `q<i>`.
 */
export function questionId(i: number) {
  return `q${i}`;
}
