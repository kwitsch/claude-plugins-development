import { describe, expect, it } from "vitest";
import { checkSummary, reviewVerdict } from "./checks.ts";

const OWN = "github-issue-system/review";

const a = (login: string, state: string, oid = "h") => ({ author: { login }, state, commit: { oid } });

describe("reviewVerdict (reference cases)", () => {
  it("COMMENTED is not decisive; an approval on an older commit is not on head", () => {
    expect(reviewVerdict([a("g", "COMMENTED"), a("g", "APPROVED", "old"), a("g", "COMMENTED")], "h")).toEqual({ approved: true, approvedOnHead: false, changesRequestedBy: [] });
  });

  it("collects change requests per author", () => {
    expect(reviewVerdict([a("g", "APPROVED"), a("c", "CHANGES_REQUESTED")], "h").changesRequestedBy).toEqual(["c"]);
  });

  it("a later approval clears the same author's change request", () => {
    expect(reviewVerdict([a("c", "CHANGES_REQUESTED"), a("c", "APPROVED")], "h").changesRequestedBy).toEqual([]);
  });

  it("a dismissal clears the author's verdict", () => {
    expect(reviewVerdict([a("g", "APPROVED"), a("g", "DISMISSED")], "h").approved).toBe(false);
    expect(reviewVerdict([a("c", "CHANGES_REQUESTED"), a("c", "DISMISSED")], "h").changesRequestedBy).toEqual([]);
  });

  it("the viewer's COMMENTED review bodies never count as approval or change request", () => {
    expect(reviewVerdict([a("me", "COMMENTED")], "h")).toEqual({ approved: false, approvedOnHead: false, changesRequestedBy: [] });
  });
});

describe("checkSummary", () => {
  it("reference case: running, failed, skipped and a pending status context", () => {
    expect(
      checkSummary([
        { __typename: "CheckRun", name: "ci", status: "IN_PROGRESS" },
        { __typename: "CheckRun", name: "e2e", status: "COMPLETED", conclusion: "FAILURE" },
        { __typename: "CheckRun", name: "drift", status: "COMPLETED", conclusion: "SKIPPED" },
        { __typename: "StatusContext", context: "legacy", state: "PENDING" },
      ], OWN),
    ).toEqual({ pending: ["ci", "legacy"], failed: ["e2e"] });
  });

  it("the ignored own context is neither pending nor failed", () => {
    expect(checkSummary([{ __typename: "StatusContext", context: OWN, state: "PENDING" }], OWN)).toEqual({ pending: [], failed: [] });
    expect(checkSummary([{ __typename: "StatusContext", context: OWN, state: "FAILURE" }], OWN)).toEqual({ pending: [], failed: [] });
  });

  it("a failed status context and an EXPECTED one count", () => {
    expect(checkSummary([{ __typename: "StatusContext", context: "ext", state: "ERROR" }, { __typename: "StatusContext", context: "req", state: "EXPECTED" }], OWN)).toEqual({ pending: ["req"], failed: ["ext"] });
  });
});
