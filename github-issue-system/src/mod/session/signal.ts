import { cut } from "../text.js";

type SignalPr = { number: number; headOid: string; headRefName: string };

const TAIL = "Fix on the same branch, commit and push. Do not open a new PR or merge.";

const FINDINGS_MAX = 8000;

const named = (pr: SignalPr) => `PR #${String(pr.number)} (head ${pr.headOid.slice(0, 7)}, branch ${pr.headRefName})`;

/**
 * The message to the owning session about blocking review findings on its head.
 *
 * @param pr - The PR.
 * @param findings - The blocking findings list, undefined when it is not in memory (after a restart).
 * @param reviewUrl - The URL of the review carrying them.
 * @returns The message.
 */
export function findingsSignal(pr: SignalPr, findings: string | undefined, reviewUrl: string | undefined) {
  const what = findings === undefined ? `Read them in the review: ${reviewUrl ?? "the latest github-issue-system review on the PR"}.` : cut(findings, FINDINGS_MAX);

  return `github-issue-system: the review of ${named(pr)} found blocking findings.\n\n${what}\n\n${TAIL}`;
}

/**
 * The message to the owning session about failed checks on its head.
 *
 * @param pr - The PR.
 * @param failed - The failed check names.
 * @returns The message.
 */
export const checksSignal = (pr: SignalPr, failed: ReadonlyArray<string>) => `github-issue-system: checks failed on ${named(pr)}: ${failed.join(", ")}. Read the logs with gh run view --log-failed.\n\n${TAIL}`;

/**
 * The message to the owning session about a merge conflict.
 *
 * @param pr - The PR.
 * @param defaultBranch - The repository's default branch.
 * @returns The message.
 */
export const conflictSignal = (pr: SignalPr, defaultBranch: string) => `github-issue-system: ${named(pr)} has a merge conflict. Merge origin/${defaultBranch} into the branch; no rebase, no force push.\n\n${TAIL}`;
