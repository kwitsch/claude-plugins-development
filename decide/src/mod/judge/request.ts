import { jevInput } from "../jev/request.js";
import { clipAnswer, head, judgeParagraphs, TASK_MAX } from "./excerpt.js";

/** The five ways a final answer can leave the user's task. */
export type TaskState = "done" | "stopped_early" | "open_decision" | "blocked" | "info";

const STATES: Record<TaskState, string> = {
  done: "The task the user gave is complete. Nothing is left for the user to decide; optional suggestions, next-step ideas or a closing 'let me know if you want changes' still count as done.",
  stopped_early: "The assistant ended the turn before the user's task was fully done (part of the work left undone), without asking the user anything or naming an error that stops it.",
  open_decision: "The assistant needs the user's answer, choice, approval or go-ahead before the work can continue: a question, an option list, 'open decision', 'awaiting your go-ahead', with or without a question mark.",
  blocked: "The assistant could not continue because of an error, a failure or missing access that it cannot fix itself, and asks nothing.",
  info: "The user only asked for information or an explanation, and the answer gives it; no work was requested.",
};

const STATE_NAMES = new Set<string>(Object.keys(STATES));

const STATE_QUESTION = "How does the assistant's final answer leave the user's task? Judge the meaning, not punctuation: a rhetorical question or a '?' inside code or a URL is not a question to the user.";

const PARAGRAPH_QUESTION = "Which paragraph of the assistant's final answer holds the question or decision it leaves to the user?";

const NONE = "none";

const CHECK_QUESTION = "Does this paragraph ask the reader to answer, choose, approve or decide something before the work can go on?";

const CHECK_CRITERIA = {
  true: "a question or decision for the reader, an option list to pick from, a request for approval or go-ahead, with or without a question mark",
  false: "a report, a result, optional next steps, a rhetorical question, or a polite closer such as 'let me know if you want changes'",
};

const OPTION_MAX = 300;

const CHECK_MAX = 2000;

/**
 * Whether a choice names one of the five task states.
 *
 * @param s - The choice.
 * @returns True for a task state.
 */
export const isTaskState = (s: string): s is TaskState => STATE_NAMES.has(s);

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

  const input = jevInput(state, [
    { type: "choice", instructions: STATE_QUESTION, criteria: STATES },
    { type: "choice", instructions: PARAGRAPH_QUESTION, criteria },
  ]);

  return { input, paragraphs };
}

/**
 * The paragraph check: one `noul` question on the located paragraph alone.
 *
 * @param paragraph - The paragraph the verdict request pointed at.
 * @returns The tool input (without `tool`).
 */
export function checkRequest(paragraph: string) {
  return jevInput(head(paragraph, CHECK_MAX), [{ type: "noul", instructions: CHECK_QUESTION, criteria: CHECK_CRITERIA }]);
}
