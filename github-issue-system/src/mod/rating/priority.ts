import { topChoice } from "../jev/answer.js";
import type { JevAnswer } from "../jev/answer.js";
import { jevInput } from "../jev/request.js";
import { cut } from "../text.js";

/** A ticket's priority for the pane, rated by jev or by rule. */
export type Priority = { level: "high" | "normal" | "low"; source: "jev" | "rule" };

const CRITERIA = { high: "a bug that breaks a main use or blocks other work", normal: "a regular bug or feature", low: "cosmetic, minor or nice-to-have" };

/**
 * One jev request for a ticket's priority.
 *
 * @param issue - The issue title and body.
 * @returns The jev input.
 */
export const priorityRequest = (issue: { title: string; body: string }) => jevInput(cut(`${issue.title}\n\n${issue.body}`, 4000), [{ type: "choice" as const, instructions: "How urgent is this GitHub issue for its repository?", criteria: CRITERIA }]);

/**
 * The priority: jev's confident choice, else `high` for a bug and `normal` for an enhancement.
 *
 * @param issue - The issue's kind.
 * @param answers - jev's answers to `priorityRequest`, or undefined.
 * @returns The priority.
 */
export function priorityOf(issue: { kind: "bug" | "enhancement" }, answers: ReadonlyArray<JevAnswer> | undefined) {
  const c = topChoice(answers?.[0]);

  if (c === "high" || c === "normal" || c === "low") {
    return { level: c, source: "jev" } satisfies Priority;
  }

  return { level: issue.kind === "bug" ? "high" : "normal", source: "rule" } satisfies Priority;
}
