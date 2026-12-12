import type { Claim, Issue } from "../../src/mod/github/issues.ts";
import type { PrStatus } from "../../src/mod/github/pr.ts";

/** Shared constants of the fake world. */
export const FX = {
  VIEWER: "me",
  SESSION: "11111111-2222-4333-8444-555555555555",
  HEAD: "a".repeat(40),
  OLD: "b".repeat(40),
  T0: Date.parse("2026-12-01T12:00:00Z"),
  APPROVE: JSON.stringify({ summary: "Looks right.", findings: [] }),
  REPO: { owner: "o", name: "r", nameWithOwner: "o/r", url: "https://github.com/o/r", defaultBranch: "main" },
};

/**
 * An ISO time.
 *
 * @param ms - Epoch milliseconds.
 * @returns The ISO string.
 */
export const iso = (ms: number) => new Date(ms).toISOString();

/**
 * The branch the fake claim of issue `n` names.
 *
 * @param n - The issue number.
 * @returns The branch.
 */
export const branchOf = (n: number) => `fix/issue-${String(n)}-b`;

/**
 * A parsed issue.
 *
 * @param n - The number.
 * @param over - Field overrides.
 * @returns The issue.
 */
export const issueOf = (n = 7, over: Partial<Issue> = {}): Issue => ({ number: n, title: `Issue ${String(n)}`, url: `https://github.com/o/r/issues/${String(n)}`, body: "It is broken.", createdAt: iso(FX.T0), kind: "bug", partial: false, help: false, openPrs: [], ...over });

/**
 * The fake claim of issue `n`.
 *
 * @param n - The issue number.
 * @returns The claim.
 */
export const claimOf = (n = 7): Claim => ({ sessionId: FX.SESSION, name: `gis-${String(n)}-1`, branch: branchOf(n), at: iso(FX.T0) });

/**
 * A ready PR status of issue 7's branch (override fields to break it).
 *
 * @param over - Field overrides.
 * @returns The status.
 */
export const prStatus = (over: Partial<PrStatus> = {}): PrStatus => ({
  number: 5,
  url: "https://github.com/o/r/pull/5",
  author: FX.VIEWER,
  state: "OPEN",
  isDraft: false,
  mergeable: "MERGEABLE",
  headRefName: branchOf(7),
  headOid: FX.HEAD,
  headCommittedAt: iso(FX.T0),
  closes: [7],
  pending: [],
  failed: [],
  changesRequestedBy: [],
  review: "approved",
  reviewUrl: "https://github.com/o/r/pull/5#pullrequestreview-1",
  markerOnHead: "approved",
  statusOnHead: "success",
  findingsRounds: 0,
  incomplete: false,
  blockers: [],
  ready: true,
  ...over,
});
