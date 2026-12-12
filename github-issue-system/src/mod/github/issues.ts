import { at, nodes, num, str } from "./json.js";
import { parseClaim, parseStuck } from "./markers.js";

/** The viewer's claim marker on an issue: the background session and its branch; `at` is the comment's time. */
export type Claim = { sessionId: string; name: string; branch: string; at: string };

/** One open issue as the tick reads it. */
export type Issue = {
  number: number;
  title: string;
  url: string;
  body: string;
  createdAt: string;
  kind: "bug" | "enhancement";
  claim?: Claim;
  stuck?: string;
  help: boolean;
  openPrs: Array<number>;
  /** The comment list was longer than one page: a claim may be out of sight. */
  partial: boolean;
};

function viewerComments(node: unknown, viewer: string) {
  return nodes(at(node, "comments"))
    .filter((c) => str(at(c, "author", "login")) === viewer)
    .map((c) => ({ body: str(at(c, "body")), createdAt: str(at(c, "createdAt")) }));
}

function claimOf(comments: ReadonlyArray<{ body: string; createdAt: string }>) {
  let claim: Claim | undefined;

  for (const c of comments) {
    const parsed = parseClaim(c.body);

    // WARNING: the earliest claim wins: two loops that both dispatched leave two claims, and the later one removes its own session.
    if (parsed !== undefined && claim === undefined) {
      claim = { ...parsed, at: c.createdAt };
    }
  }

  return claim;
}

function stuckOf(comments: ReadonlyArray<{ body: string }>) {
  let stuck: string | undefined;

  for (const c of comments) {
    stuck = parseStuck(c.body) ?? stuck;
  }

  return stuck;
}

/**
 * Reads `ISSUES_QUERY`'s reply; only claim and stuck markers in comments by the viewer count.
 *
 * @param json - The parsed `gh api graphql` output.
 * @param viewer - The authenticated gh login.
 * @returns The issues.
 */
export function readIssues(json: unknown, viewer: string) {
  const out: Array<Issue> = [];

  for (const n of nodes(at(json, "data", "repository", "issues"))) {
    const number = num(at(n, "number"));

    if (number === undefined) {
      continue;
    }

    const labels = new Set(nodes(at(n, "labels")).map((l) => str(at(l, "name"))));
    const comments = viewerComments(n, viewer);

    out.push({
      number,
      title: str(at(n, "title")),
      url: str(at(n, "url")),
      body: str(at(n, "body")),
      createdAt: str(at(n, "createdAt")),
      kind: labels.has("bug") ? "bug" : "enhancement",
      claim: claimOf(comments),
      stuck: stuckOf(comments),
      help: labels.has("help wanted"),
      partial: at(n, "comments", "pageInfo", "hasPreviousPage") === true,
      openPrs: nodes(at(n, "closedByPullRequestsReferences")).flatMap((p) => {
        const pr = num(at(p, "number"));

        return pr !== undefined && str(at(p, "state")) === "OPEN" ? [pr] : [];
      }),
    });
  }

  return out;
}

/**
 * Reads `CLOSED_QUERY`'s reply: the closed issues carrying the viewer's claim.
 *
 * @param json - The parsed `gh api graphql` output.
 * @param viewer - The authenticated gh login.
 * @returns The closed issues and their claims.
 */
export function readClosedClaims(json: unknown, viewer: string) {
  const out: Array<{ number: number; claim: Claim }> = [];

  for (const n of nodes(at(json, "data", "repository", "issues"))) {
    const number = num(at(n, "number"));
    const claim = claimOf(viewerComments(n, viewer));

    if (number !== undefined && claim !== undefined) {
      out.push({ number, claim });
    }
  }

  return out;
}

const rank = (i: Pick<Issue, "kind">) => (i.kind === "bug" ? 0 : 1);

/**
 * Dispatch order: bugs first, then enhancements; oldest first inside each group.
 *
 * @param a - One issue.
 * @param b - The other.
 * @returns The comparator value.
 */
export const order = (a: Pick<Issue, "kind" | "createdAt">, b: Pick<Issue, "kind" | "createdAt">) => rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt);

/**
 * Whether an unclaimed issue may be dispatched: no help wanted label, no open closing PR, no claim, no stuck marker,
 * and a comment list read completely (a claim may hide beyond one page).
 *
 * @param issue - The issue.
 * @returns True when eligible.
 */
export const eligible = (issue: Issue) => !issue.help && issue.openPrs.length === 0 && issue.claim === undefined && issue.stuck === undefined && !issue.partial;
