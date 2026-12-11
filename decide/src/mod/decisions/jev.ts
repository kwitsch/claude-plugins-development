import type { JevAnswer } from "../jev/answer.js";
import { jevInput } from "../jev/request.js";
import { optionText } from "../questions/options.js";
import type { OpenQuestion } from "../questions/options.js";
import { answerByKey, decisionContext, optionKey } from "./context.js";
import type { Decision } from "./context.js";

/** Tier 0 takes jev's pick only at or above this top probability. */
export const DECIDE_TOP = 0.8;

/**
 * Tier 0: one jev-api request with a `choice` question per open question, the options as criteria (`o1` … `o4`).
 *
 * @param task - The user's task.
 * @param excerpt - The located paragraph.
 * @param questions - The open questions.
 * @returns The tool input (without `tool`).
 */
export function choiceRequest(task: string, excerpt: string, questions: ReadonlyArray<OpenQuestion>) {
  return jevInput(
    decisionContext(task, excerpt),
    questions.map((q) => ({
      type: "choice" as const,
      instructions: `${q.question} Pick the option that best fits the user's task; prefer the safe, reversible option when the context names a risk.`,
      criteria: Object.fromEntries(q.options.map((o, i) => [optionKey(i), optionText(o)] as const)),
    })),
  );
}

/**
 * Tier 0's decisions: a question is decided only when jev's choice is an offered option with probability of at
 * least `DECIDE_TOP` that is also the highest of all options.
 *
 * @param answers - The parsed choice answers, one per question (undefined when the request failed).
 * @param questions - The open questions.
 * @returns Per question the decision, or undefined (escalate).
 */
export function jevDecisions(answers: ReadonlyArray<JevAnswer> | undefined, questions: ReadonlyArray<OpenQuestion>) {
  return questions.map((q, i) => {
    const a = answers?.[i];

    if (a?.type !== "choice") {
      return undefined;
    }

    const chosen = a.probabilities[a.choice] ?? 0;
    const others = Object.entries(a.probabilities).flatMap(([k, p]) => (k === a.choice ? [] : p));
    const answer = answerByKey(q, a.choice);

    return answer === undefined || chosen < DECIDE_TOP || others.some((p) => p >= chosen) ? undefined : ({ question: q.question, answer, by: "jev" } satisfies Decision);
  });
}
