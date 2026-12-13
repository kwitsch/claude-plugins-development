import { reviewMarker } from "../github/markers.js";
import { REVIEW_CONTEXT } from "../github/pr.js";
import { LIMITS } from "../limits.js";
import type { RatedFinding } from "../rating/severity.js";
import { cut, printable } from "../text.js";
import type { Reviewer } from "../tools/state.js";

/**
 * The reviewer command (prompt on stdin): Copilot CLI when installed, else `claude -p`.
 *
 * @param reviewer - The reviewer.
 * @returns The argv.
 */
export const reviewerArgv = (reviewer: Reviewer) => (reviewer === "copilot" ? ["copilot", "--silent", "--no-ask-user", "--no-auto-update"] : ["claude", "-p", "--output-format", "text"]);

/**
 * The review verdict: findings when any finding is blocking.
 *
 * @param rated - The rated findings.
 * @returns The verdict.
 */
export const verdictOf = (rated: ReadonlyArray<RatedFinding>) => (rated.some((f) => f.blocking) ? ("findings" as const) : ("approved" as const));

/**
 * A markdown list of findings: path:line, reviewer severity, rating source, body.
 *
 * @param rated - The findings.
 * @returns The list.
 */
export const findingList = (rated: ReadonlyArray<RatedFinding>) => rated.map((f) => `- \`${f.line === null ? f.path : `${f.path}:${String(f.line)}`}\` (${f.severity}, ${f.source}) ${cut(printable(f.body, false), 1000)}`).join("\n");

/**
 * The PR review body: the marker, the summary, the blocking findings and the notes.
 *
 * @param rated - The rated findings.
 * @param summary - The reviewer's summary.
 * @param head - The reviewed head SHA.
 * @returns The body.
 */
export function reviewBody(rated: ReadonlyArray<RatedFinding>, summary: string, head: string) {
  const blocking = rated.filter((f) => f.blocking);
  const notes = rated.filter((f) => !f.blocking);
  const text = cut(printable(summary, true).trim(), 4000);

  return cut([reviewMarker(head, verdictOf(rated)), text === "" ? "No summary." : text, "", "Blocking findings:", blocking.length === 0 ? "none" : findingList(blocking), "", "Notes (not blocking):", notes.length === 0 ? "none" : findingList(notes)].join("\n"), LIMITS.REVIEW_BODY_MAX);
}

/**
 * The argv that sets the `github-issue-system/review` commit status on a head.
 *
 * @param repo - `owner/name`.
 * @param head - The head SHA.
 * @param rated - The rated findings (empty for a status re-post of an approval).
 * @returns The argv.
 */
export function statusArgv(repo: string, head: string, rated: ReadonlyArray<RatedFinding>) {
  const verdict = verdictOf(rated);
  const blocking = rated.filter((f) => f.blocking).length;
  const notes = rated.length - blocking;
  const description = verdict === "findings" ? `${String(blocking)} blocking findings` : notes === 0 ? "approved" : `approved, ${String(notes)} notes`;

  return ["gh", "api", "--method", "POST", `repos/${repo}/statuses/${head}`, "-f", `state=${verdict === "approved" ? "success" : "failure"}`, "-f", `context=${REVIEW_CONTEXT}`, "-f", `description=${description}`];
}
