import { describe, expect, it } from "vitest";
import { reviewMarker } from "./markers.ts";
import { readPr, REVIEW_CONTEXT } from "./pr.ts";
import { PR_QUERY } from "./queries.ts";

const VIEWER = "me";
const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);
const SHA7 = "aaaaaaa";

const statusCtx = (state: string, context = REVIEW_CONTEXT) => ({ __typename: "StatusContext", context, state });
const checkRun = (name: string, status: string, conclusion: string | null = null) => ({ __typename: "CheckRun", name, status, conclusion });
const review = (body: string, oid = HEAD, login = VIEWER, state = "COMMENTED") => ({ author: { login }, state, body, url: `https://github.com/o/r/pull/5#review-${oid.slice(0, 1)}-${login}`, commit: { oid } });
const approvedOnHead = () => review(reviewMarker(HEAD, "approved"));

type PrOverride = Partial<{ state: string; isDraft: boolean; mergeable: string; comments: { nodes: Array<{ author: { login: string }; body: string }> } }>;

function prJson(over: PrOverride = {}, contexts: Array<unknown> = [statusCtx("SUCCESS")], reviews: Array<unknown> = [approvedOnHead()]) {
  return {
    data: {
      repository: {
        pullRequest: {
          number: 5,
          url: "https://github.com/o/r/pull/5",
          state: "OPEN",
          isDraft: false,
          mergeable: "MERGEABLE",
          headRefName: "fix/issue-7-crash",
          headRefOid: HEAD,
          author: { login: VIEWER },
          closingIssuesReferences: { nodes: [{ number: 7 }] },
          reviews: { nodes: reviews },
          commits: { nodes: [{ commit: { committedDate: "2026-12-01T12:00:00Z", statusCheckRollup: { contexts: { nodes: contexts } } } }] },
          ...over,
        },
      },
    },
  };
}

const read = (...args: Parameters<typeof prJson>) => readPr(prJson(...args), VIEWER);

describe("readPr: a ready PR", () => {
  it("is approved on head with the status, no blockers", () => {
    expect(read()).toEqual({
      number: 5,
      url: "https://github.com/o/r/pull/5",
      author: VIEWER,
      state: "OPEN",
      isDraft: false,
      mergeable: "MERGEABLE",
      headRefName: "fix/issue-7-crash",
      headOid: HEAD,
      headCommittedAt: "2026-12-01T12:00:00Z",
      closes: [7],
      pending: [],
      failed: [],
      changesRequestedBy: [],
      review: "approved",
      reviewUrl: `https://github.com/o/r/pull/5#review-a-${VIEWER}`,
      markerOnHead: "approved",
      statusOnHead: "success",
      findingsRounds: 0,
      incomplete: false,
      blockers: [],
      ready: true,
    });
  });
});

describe("readPr: each blocker on its own", () => {
  const rows: Array<[string, ReturnType<typeof read>, Array<string>]> = [
    ["state MERGED", read({ state: "MERGED" }), ["state MERGED"]],
    ["draft", read({ isDraft: true }), ["draft"]],
    ["conflicting", read({ mergeable: "CONFLICTING" }), ["mergeable CONFLICTING"]],
    ["mergeability unknown", read({ mergeable: "UNKNOWN" }), ["mergeable UNKNOWN"]],
    ["a running check", read({}, [statusCtx("SUCCESS"), checkRun("ci", "IN_PROGRESS")]), ["checks running: ci"]],
    ["a failed check", read({}, [statusCtx("SUCCESS"), checkRun("ci", "COMPLETED", "FAILURE")]), ["checks failed: ci"]],
    ["a human change request", read({}, undefined, [approvedOnHead(), review("Please change", HEAD, "alice", "CHANGES_REQUESTED")]), ["changes requested by alice"]],
    ["no review", read({}, undefined, []), [`not reviewed on ${SHA7}`]],
    ["review findings", read({}, [statusCtx("FAILURE")], [review(reviewMarker(HEAD, "findings"))]), [`review findings on ${SHA7}`]],
  ];

  it.each(rows)("%s", (_name, pr, blockers) => {
    expect(pr?.blockers).toEqual(blockers);
    expect(pr?.ready).toBe(false);
  });
});

type Page = { pageInfo: { hasPreviousPage?: boolean; hasNextPage?: boolean } };

function withPages(reviewsPage: Partial<Page>, contextsPage: Partial<Page>) {
  const json = prJson();
  const pr = json.data.repository.pullRequest;

  pr.reviews = { ...pr.reviews, ...reviewsPage };

  const commit = pr.commits.nodes[0]?.commit;

  if (commit !== undefined) {
    commit.statusCheckRollup.contexts = { ...commit.statusCheckRollup.contexts, ...contextsPage };
  }

  return readPr(json, VIEWER);
}

describe("readPr: an incomplete read fails closed", () => {
  it("more reviews than one page: not ready", () => {
    expect(withPages({ pageInfo: { hasPreviousPage: true } }, {})).toMatchObject({ incomplete: true, ready: false, blockers: ["more reviews or checks than one page: not read completely"] });
  });

  it("more check contexts than one page: not ready (a failing check may hide beyond it)", () => {
    expect(withPages({}, { pageInfo: { hasNextPage: true } })).toMatchObject({ incomplete: true, ready: false });
  });

  it("complete pages are ready", () => {
    expect(withPages({ pageInfo: { hasPreviousPage: false } }, { pageInfo: { hasNextPage: false } })).toMatchObject({ incomplete: false, ready: true });
  });
});

describe("readPr: the review gate reads only GitHub data for the current head", () => {
  it("an approved marker without the status is not approved", () => {
    expect(read({}, [])).toMatchObject({ review: "none", markerOnHead: "approved", statusOnHead: "none", ready: false });
  });

  it("a success status without a marker is not approved", () => {
    expect(read({}, [statusCtx("SUCCESS")], [])).toMatchObject({ review: "none", markerOnHead: undefined, ready: false });
  });

  it("a marker on an old head is not approved", () => {
    expect(read({}, [statusCtx("SUCCESS")], [review(reviewMarker(OLD, "approved"), OLD)])).toMatchObject({ review: "none", markerOnHead: undefined });
  });

  it("a failed own status under an approved marker is not approved", () => {
    expect(read({}, [statusCtx("FAILURE")])).toMatchObject({ review: "none", statusOnHead: "failure" });
  });

  it("a marker in another author's review is ignored", () => {
    expect(read({}, [statusCtx("SUCCESS")], [review(reviewMarker(HEAD, "approved"), HEAD, "mallory")])).toMatchObject({ review: "none", markerOnHead: undefined });
  });

  it("a marker in a PR issue comment is ignored", () => {
    expect(read({ comments: { nodes: [{ author: { login: VIEWER }, body: reviewMarker(HEAD, "approved") }] } }, [statusCtx("SUCCESS")], [])).toMatchObject({ review: "none", ready: false });
  });

  it("a native APPROVED review alone does not make the PR ready", () => {
    expect(read({}, [statusCtx("SUCCESS")], [review("LGTM", HEAD, "bob", "APPROVED")])).toMatchObject({ review: "none", ready: false });
  });

  it("findingsRounds counts the viewer's findings review bodies; reviewUrl is the head's marker review", () => {
    const pr = read({}, [statusCtx("SUCCESS")], [review(reviewMarker(OLD, "findings"), OLD), review(reviewMarker("c".repeat(40), "findings"), "c".repeat(40)), review(reviewMarker("d".repeat(40), "findings"), "d".repeat(40), "mallory"), approvedOnHead()]);

    expect(pr?.findingsRounds).toBe(2);
    expect(pr?.reviewUrl).toBe(`https://github.com/o/r/pull/5#review-a-${VIEWER}`);
    expect(pr?.ready).toBe(true);
  });

  it("the own pending status is no pending check", () => {
    expect(read({}, [statusCtx("PENDING")])).toMatchObject({ pending: [], statusOnHead: "none", review: "none" });
  });
});

describe("readPr: input", () => {
  it("answers undefined without a pullRequest", () => {
    expect(readPr({ data: { repository: { pullRequest: null } } }, VIEWER)).toBeUndefined();
  });
});

describe("PR_QUERY and REVIEW_CONTEXT", () => {
  it("fetch no review threads; review nodes carry body and url; the author and head commit date are read", () => {
    expect(PR_QUERY.includes("reviewThreads")).toBe(false);
    expect(PR_QUERY).toContain("reviews(last:100){pageInfo{hasPreviousPage} nodes{author{login} state body url commit{oid}}}");
    expect(PR_QUERY).toContain("contexts(first:100){pageInfo{hasNextPage} nodes{");
    expect(PR_QUERY).toContain("author{login} closingIssuesReferences");
    expect(PR_QUERY).toContain("commit{committedDate statusCheckRollup");
  });

  it("pins the review status context", () => {
    expect(REVIEW_CONTEXT).toBe("github-issue-system/review");
  });
});

const findings = (oid: string) => review(reviewMarker(oid, "findings"), oid);

describe("readPr: findings rounds count heads, not reviews", () => {
  it("two findings reviews of the same head are one round; another head is another", () => {
    expect(read({}, [statusCtx("FAILURE")], [findings(OLD), findings(OLD), findings(HEAD)])?.findingsRounds).toBe(2);
    expect(read({}, [statusCtx("FAILURE")], [findings(HEAD), findings(HEAD)])?.findingsRounds).toBe(1);
  });
});
