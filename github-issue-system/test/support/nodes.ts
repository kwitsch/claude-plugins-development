import { claimBody } from "../../src/mod/github/markers.ts";
import { branchOf, FX, iso } from "./ticket.fixture.ts";

type NodeComment = { author: { login: string }; body: string; createdAt: string };

type PrOver = Partial<{ state: string; isDraft: boolean; mergeable: string; headRefName: string; headRefOid: string; author: { login: string }; closingIssuesReferences: unknown; reviews: unknown; commits: unknown }>;

/**
 * A raw open-issue node as `ISSUES_QUERY` returns it; issue `n` was created before issue `n + 1`.
 *
 * @param n - The number.
 * @param kind - The label.
 * @returns The node.
 */
export function issueNode(n: number, kind: "bug" | "enhancement" = "bug") {
  const comments: Array<NodeComment> = [];

  return {
    number: n,
    title: `Issue ${String(n)}`,
    url: `https://github.com/o/r/issues/${String(n)}`,
    body: "It is broken.",
    createdAt: `2026-11-${String(n).padStart(2, "0")}T00:00:00Z`,
    labels: { nodes: [{ name: kind }] },
    comments: { nodes: comments },
    closedByPullRequestsReferences: { nodes: [] },
  };
}

/**
 * A raw issue node carrying the viewer's claim (branch `branchOf(n)`).
 *
 * @param n - The number.
 * @param at - When the claim was posted.
 * @param sessionId - The claimed session.
 * @returns The node.
 */
export function claimedNode(n: number, at = FX.T0, sessionId = FX.SESSION) {
  const node = issueNode(n);

  node.comments.nodes.push({ author: { login: FX.VIEWER }, body: claimBody(sessionId, `gis-${String(n)}-1`, branchOf(n)), createdAt: iso(at) });

  return node;
}

/**
 * A raw PR node as `PR_QUERY` returns it (open, mergeable, head `FX.HEAD`, committed at `FX.T0`).
 *
 * @param n - The PR number.
 * @param branch - The head branch.
 * @param over - Field overrides.
 * @param contexts - The rollup contexts.
 * @param reviews - The review nodes.
 * @returns The node.
 */
export function prNode(n: number, branch: string, over: PrOver = {}, contexts: Array<unknown> = [], reviews: Array<unknown> = []) {
  return {
    number: n,
    url: `https://github.com/o/r/pull/${String(n)}`,
    state: "OPEN",
    isDraft: false,
    mergeable: "MERGEABLE",
    headRefName: branch,
    headRefOid: FX.HEAD,
    author: { login: FX.VIEWER },
    closingIssuesReferences: { nodes: [] },
    reviews: { nodes: reviews },
    commits: { nodes: [{ commit: { committedDate: iso(FX.T0), statusCheckRollup: { contexts: { nodes: contexts } } } }] },
    ...over,
  };
}

/**
 * A raw review node.
 *
 * @param body - The review body.
 * @param oid - The reviewed commit.
 * @param login - The author.
 * @param state - The review state.
 * @returns The node.
 */
export const reviewNode = (body: string, oid = FX.HEAD, login = FX.VIEWER, state = "COMMENTED") => ({ author: { login }, state, body, url: "https://github.com/o/r/pull/5#pullrequestreview-1", commit: { oid } });

/** Raw rollup contexts: the plugin's review status and a check run. */
export const ctx = {
  status: (state: string) => ({ __typename: "StatusContext", context: "github-issue-system/review", state }),
  check: (name: string, status: string, conclusion: string | null = null) => ({ __typename: "CheckRun", name, status, conclusion }),
};
