import { LIMITS } from "../limits.js";
import { cut, printable } from "../text.js";

/** The largest diff the reviewer gets, in UTF-8 bytes; a larger one marks the ticket stuck. */
export const REVIEW_DIFF_MAX = 400_000;

function utf8Bytes(text: string) {
  let n = 0;

  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;

    n += c < 128 ? 1 : c < 2048 ? 2 : c < 65_536 ? 3 : 4;
  }

  return n;
}

/**
 * Whether a diff fits the reviewer.
 *
 * @param diff - The `gh pr diff` output.
 * @returns True when at most `REVIEW_DIFF_MAX` UTF-8 bytes.
 */
export const diffFits = (diff: string) => utf8Bytes(diff) <= REVIEW_DIFF_MAX;

/**
 * The reviewer's prompt (sent on stdin): the issue, the PR head, what counts as a finding, the JSON answer shape, the diff.
 *
 * @param issue - The issue.
 * @param pr - The PR number and head SHA.
 * @param diff - The diff.
 * @returns The prompt.
 */
export function reviewPrompt(issue: { number: number; title: string; body: string }, pr: { number: number; headOid: string }, diff: string) {
  return [
    `You review pull request #${String(pr.number)} (head ${pr.headOid}) for GitHub issue #${String(issue.number)}: ${printable(issue.title, false)}`,
    "",
    "Issue text:",
    cut(issue.body, LIMITS.ISSUE_BODY_MAX),
    "",
    "Report only findings: correctness bugs, security problems, unmet issue requirements and broken tests. Style nits are not findings. Severity blocker means the change is wrong or unsafe to merge; major is a real problem that must be fixed; minor is a small problem.",
    "",
    "Answer with exactly one JSON object and nothing after it:",
    "{\"summary\": string, \"findings\": [{\"path\": string, \"line\": number|null, \"severity\": \"blocker\"|\"major\"|\"minor\", \"body\": string}]}",
    "",
    "Diff:",
    diff,
  ].join("\n");
}
