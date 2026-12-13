import { describe, expect, it } from "vitest";
import { eligible, order, readClosedClaims, readIssues } from "./issues.ts";
import type { Issue } from "./issues.ts";
import { claimBody, stuckBody } from "./markers.ts";

const VIEWER = "me";
const SID = "123e4567-e89b-12d3-a456-426614174000";

type Over = Partial<{ labels: unknown; comments: unknown; closedByPullRequestsReferences: unknown }>;

const comment = (body: string, login = VIEWER, createdAt = "2026-01-03T00:00:00Z") => ({ author: { login }, body, createdAt });

const node = (number: number, over: Over = {}) => ({
  number,
  title: `Issue ${String(number)}`,
  url: `https://github.com/o/r/issues/${String(number)}`,
  body: "text",
  createdAt: "2026-01-02T00:00:00Z",
  labels: { nodes: [{ name: "enhancement" }] },
  comments: { nodes: [] },
  closedByPullRequestsReferences: { nodes: [] },
  ...over,
});

const wrap = (list: Array<unknown>) => ({ data: { repository: { issues: { nodes: list } } } });

const one = (over: Over) => readIssues(wrap([node(1, over)]), VIEWER)[0];

describe("readIssues", () => {
  it("reads the plain fields; no claim, no stuck, no help, no open PR", () => {
    expect(readIssues(wrap([node(1)]), VIEWER)).toEqual([{ number: 1, title: "Issue 1", url: "https://github.com/o/r/issues/1", body: "text", createdAt: "2026-01-02T00:00:00Z", kind: "enhancement", claim: undefined, stuck: undefined, help: false, openPrs: [], partial: false }]);
  });

  it("a bug label makes kind bug; help wanted sets help", () => {
    expect(one({ labels: { nodes: [{ name: "bug" }, { name: "help wanted" }] } })).toMatchObject({ kind: "bug", help: true });
  });

  it("only OPEN closing PRs count", () => {
    expect(one({ closedByPullRequestsReferences: { nodes: [{ number: 9, state: "OPEN" }, { number: 8, state: "MERGED" }] } })?.openPrs).toEqual([9]);
  });

  it("reads the viewer's earliest claim with its branch and comment time: the later claim of a second loop loses", () => {
    const issue = one({ comments: { nodes: [comment(claimBody("old-id", "gis-1-1", "fix/issue-1-a"), VIEWER, "2026-01-03T00:00:00Z"), comment(claimBody(SID, "gis-1-2", "fix/issue-1-b"), VIEWER, "2026-01-04T00:00:00Z")] } });

    expect(issue?.claim).toEqual({ sessionId: "old-id", name: "gis-1-1", branch: "fix/issue-1-a", at: "2026-01-03T00:00:00Z" });
  });

  it("a comment list longer than one page is partial; a claim on the visible page still counts", () => {
    const comments = { pageInfo: { hasPreviousPage: true }, nodes: [comment(claimBody(SID, "gis-1-2", "fix/issue-1-b"))] };

    expect(one({ comments: { pageInfo: { hasPreviousPage: true }, nodes: [] } })).toMatchObject({ partial: true });
    expect(one({ comments })).toMatchObject({ partial: true, claim: { sessionId: SID } });
  });

  it("claim and stuck markers from another author are ignored", () => {
    const issue = one({ comments: { nodes: [comment(claimBody(SID, "gis-1-2", "fix/issue-1-b"), "mallory"), comment(stuckBody("x"), "mallory")] } });

    expect(issue?.claim).toBeUndefined();
    expect(issue?.stuck).toBeUndefined();
  });

  it("reads the viewer's stuck reason", () => {
    expect(one({ comments: { nodes: [comment(stuckBody("session ended without a PR"))] } })?.stuck).toBe("session ended without a PR");
  });

  it("skips nodes without a number and reads nothing from a broken reply", () => {
    expect(readIssues(wrap([{ title: "x" }]), VIEWER)).toEqual([]);
    expect(readIssues({ errors: [] }, VIEWER)).toEqual([]);
  });
});

describe("readClosedClaims", () => {
  it("lists closed issues carrying the viewer's claim", () => {
    const json = wrap([{ number: 4, comments: { nodes: [comment(claimBody(SID, "gis-4-1", "feat/issue-4-x"))] } }, { number: 5, comments: { nodes: [comment("thanks")] } }, { number: 6, comments: { nodes: [comment(claimBody(SID, "gis-6-1", "feat/issue-6-x"), "mallory")] } }]);

    expect(readClosedClaims(json, VIEWER)).toEqual([{ number: 4, claim: { sessionId: SID, name: "gis-4-1", branch: "feat/issue-4-x", at: "2026-01-03T00:00:00Z" } }]);
  });
});

describe("order", () => {
  it("bugs first, then oldest first", () => {
    const list = [
      { n: 1, kind: "enhancement" as const, createdAt: "2026-01-01" },
      { n: 2, kind: "bug" as const, createdAt: "2026-01-03" },
      { n: 3, kind: "bug" as const, createdAt: "2026-01-02" },
    ];

    expect(list.sort(order).map((i) => i.n)).toEqual([3, 2, 1]);
  });
});

describe("eligible", () => {
  const base: Issue = { number: 1, title: "t", url: "u", body: "", createdAt: "2026-01-01", kind: "bug", help: false, openPrs: [], partial: false };

  it.each([
    ["plain", base, true],
    ["help wanted", { ...base, help: true }, false],
    ["comment list longer than one page", { ...base, partial: true }, false],
    ["an open closing PR", { ...base, openPrs: [9] }, false],
    ["claimed", { ...base, claim: { sessionId: SID, name: "n", branch: "b", at: "t" } }, false],
    ["stuck", { ...base, stuck: "x" }, false],
  ])("%s -> %s", (_name, issue, want) => {
    expect(eligible(issue)).toBe(want);
  });
});
