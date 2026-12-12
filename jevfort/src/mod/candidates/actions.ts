import type { ChoiceAnswer, Question } from "../jev/types.js";
import type { Candidate } from "./candidates.js";

interface Criteria {
  [key: string]: string;
}

const CLAUDE = "claude";

/**
 * The next-action choice question over the listed candidates plus `claude`.
 *
 * @param candidates - The actions Jev may take.
 * @returns The question.
 */
export function nextActionQuestion(candidates: ReadonlyArray<Candidate>) {
  const criteria: Criteria = {
    [CLAUDE]: "Something not listed: writing or editing code, composing a different command, answering or explaining to the user, planning, or any step that needs judgment.",
  };

  for (const c of candidates) {
    criteria[c.key] = c.description;
  }

  return {
    type: "choice",
    instructions: [
      "An AI coding assistant is working on the user request in `request`; `recent` lists its latest steps and their results.",
      "Pick the assistant's single best next action.",
      "Pick a listed action (read, run, skill, load) only when that exact action is clearly the right next step now. Pick a skill only when the request is squarely what that skill is for, and load a tool only when the request needs that tool. If the needed information is already in `recent`, or the assistant should now write code or reply, pick claude.",
    ].join(" "),
    criteria,
  } satisfies Question;
}

/** Whether one read-only action plus a short report fully answers the request (whole-turn bypass). */
export const singleActionQuestion: Question = {
  type: "noul",
  instructions: "Can the user request in `request` be fully answered by performing one read-only action (reading one file, or running one routine command such as the tests or git status) and briefly reporting what it shows?",
  criteria: {
    true: "Yes: the request only asks to run, read, show or check something, and a short report of that one result fully answers it",
    false: "No: it also needs code changes, several steps, investigation, explanation beyond the output, or judgment",
  },
};

/**
 * Which candidate Jev takes, or undefined to let Claude decide.
 *
 * @param answer - The next-action answer.
 * @param candidates - The offered candidates.
 * @param threshold - The minimum probability of the pick.
 * @returns The candidate to take, or `undefined`.
 */
export function pickCandidate(answer: ChoiceAnswer | undefined, candidates: ReadonlyArray<Candidate>, threshold: number) {
  if (!answer || answer.choice === CLAUDE) {
    return undefined;
  }

  if ((answer.probabilities[answer.choice] ?? 0) < threshold) {
    return undefined;
  }

  return candidates.find((c) => c.key === answer.choice);
}
