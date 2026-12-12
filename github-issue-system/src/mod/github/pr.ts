import { checkSummary, reviewVerdict } from "./checks.js";
import type { ContextNode } from "./checks.js";
import { at, nodes, num, str } from "./json.js";
import { parseReviewMarker } from "./markers.js";

/** The commit status context carrying the plugin's review verdict. */
export const REVIEW_CONTEXT = "github-issue-system/review";

/** One PR as the gate reads it from GitHub (`PR_QUERY`). */
export type PrStatus = {
  number: number;
  url: string;
  author: string;
  state: string;
  isDraft: boolean;
  mergeable: string;
  headRefName: string;
  headOid: string;
  headCommittedAt: string;
  closes: Array<number>;
  pending: Array<string>;
  failed: Array<string>;
  changesRequestedBy: Array<string>;
  review: "none" | "approved" | "findings";
  reviewUrl: string | undefined;
  markerOnHead: "approved" | "findings" | undefined;
  statusOnHead: "success" | "failure" | "none";
  findingsRounds: number;
  incomplete: boolean;
  blockers: Array<string>;
  ready: boolean;
};

function statusOf(contexts: ReadonlyArray<ContextNode>) {
  const own = contexts.find((c) => c.__typename === "StatusContext" && c.context === REVIEW_CONTEXT);
  const status: PrStatus["statusOnHead"] = own?.state === "SUCCESS" ? "success" : own?.state === "FAILURE" || own?.state === "ERROR" ? "failure" : "none";

  return status;
}

function blockersOf(p: Omit<PrStatus, "blockers" | "ready">) {
  const sha7 = p.headOid.slice(0, 7);
  const out: Array<string> = [];

  if (p.state !== "OPEN") {
    out.push(`state ${p.state}`);
  }

  if (p.isDraft) {
    out.push("draft");
  }

  if (p.mergeable !== "MERGEABLE") {
    out.push(`mergeable ${p.mergeable}`);
  }

  if (p.pending.length > 0) {
    out.push(`checks running: ${p.pending.join(", ")}`);
  }

  if (p.failed.length > 0) {
    out.push(`checks failed: ${p.failed.join(", ")}`);
  }

  if (p.changesRequestedBy.length > 0) {
    out.push(`changes requested by ${p.changesRequestedBy.join(", ")}`);
  }

  if (p.incomplete) {
    out.push("more reviews or checks than one page: not read completely");
  }

  if (p.review !== "approved") {
    out.push(p.review === "findings" ? `review findings on ${sha7}` : `not reviewed on ${sha7}`);
  }

  return out;
}

/**
 * Reads `PR_QUERY`'s reply into the merge-gate view. `review` derives only from the viewer's review bodies for the
 * current head (marker) and, for approved, the `REVIEW_CONTEXT` status `SUCCESS` on that head.
 *
 * @param json - The parsed `gh api graphql` output.
 * @param viewer - The authenticated gh login.
 * @returns The PR status, or undefined when there is no PR.
 */
export function readPr(json: unknown, viewer: string) {
  const p = at(json, "data", "repository", "pullRequest");
  const number = num(at(p, "number"));

  if (number === undefined) {
    return undefined;
  }

  const headOid = str(at(p, "headRefOid"));
  const commit = at(nodes(at(p, "commits"))[0], "commit");

  const contexts: Array<ContextNode> = nodes(at(commit, "statusCheckRollup", "contexts")).map((c) => ({
    __typename: str(at(c, "__typename")),
    name: str(at(c, "name")),
    context: str(at(c, "context")),
    status: str(at(c, "status")),
    conclusion: str(at(c, "conclusion")),
    state: str(at(c, "state")),
  }));

  const reviews = nodes(at(p, "reviews")).map((r) => ({ login: str(at(r, "author", "login")), state: str(at(r, "state")), body: str(at(r, "body")), url: str(at(r, "url")), oid: str(at(r, "commit", "oid")) }));
  const verdict = reviewVerdict(reviews.map((r) => ({ author: { login: r.login }, state: r.state, commit: { oid: r.oid } })), headOid);

  const own = reviews.flatMap((r) => {
    const marker = r.login === viewer ? parseReviewMarker(r.body) : undefined;

    return marker === undefined ? [] : [{ ...marker, url: r.url }];
  });

  const onHead = own.filter((m) => m.head === headOid).at(-1);
  const statusOnHead = statusOf(contexts);
  const { pending, failed } = checkSummary(contexts, REVIEW_CONTEXT);
  const review: PrStatus["review"] = onHead?.verdict === "findings" ? "findings" : onHead?.verdict === "approved" && statusOnHead === "success" ? "approved" : "none";

  const base: Omit<PrStatus, "blockers" | "ready"> = {
    number,
    url: str(at(p, "url")),
    author: str(at(p, "author", "login")),
    state: str(at(p, "state")),
    isDraft: at(p, "isDraft") === true,
    mergeable: str(at(p, "mergeable")),
    headRefName: str(at(p, "headRefName")),
    headOid,
    headCommittedAt: str(at(commit, "committedDate")),
    closes: nodes(at(p, "closingIssuesReferences")).flatMap((i) => {
      const n = num(at(i, "number"));

      return n === undefined ? [] : [n];
    }),
    pending,
    failed,
    changesRequestedBy: verdict.changesRequestedBy,
    review,
    reviewUrl: onHead?.url,
    markerOnHead: onHead?.verdict,
    statusOnHead,
    findingsRounds: new Set(own.filter((m) => m.verdict === "findings").map((m) => m.head)).size,
    incomplete: at(p, "reviews", "pageInfo", "hasPreviousPage") === true || at(commit, "statusCheckRollup", "contexts", "pageInfo", "hasNextPage") === true,
  };

  const blockers = blockersOf(base);

  return { ...base, blockers, ready: blockers.length === 0 } satisfies PrStatus;
}
