import { describe, expect, it } from "vitest";
import { fakeWorld } from "../../test/support/fake-io.ts";
import { branchOf, claimOf, FX, issueOf, prStatus } from "../../test/support/ticket.fixture.ts";
import { freshMemory } from "./io.ts";
import { LIMITS } from "./limits.ts";
import { cleanupSession, closeIssue, mergeTicket, retryCleanups } from "./merge.ts";
import { shortId } from "./session/agents.ts";

type F = ReturnType<typeof fakeWorld>;

const argvs = (f: F) => f.runs.map((r) => r.argv.join(" "));

describe("freshMemory", () => {
  it("starts with an unknown session list and nothing tracked", () => {
    const mem = freshMemory();

    expect(mem.sessions).toBeNull();
    expect(mem.timerCancel).toBeUndefined();
    expect(mem.merged.size + mem.removed.size + mem.cleanupTries.size).toBe(0);
  });
});

describe("cleanupSession", () => {
  it("a known session list without the id: marked removed, nothing called", async () => {
    const f = fakeWorld();

    f.mem.sessions = new Map();

    await cleanupSession(f.io, f.mem, FX.SESSION);

    expect(f.runs).toEqual([]);
    expect(f.mem.removed.has(FX.SESSION)).toBe(true);
  });

  it("an unknown session list: claude stop, then claude rm; success marks it removed", async () => {
    const f = fakeWorld();

    f.mem.sessions = null;

    await cleanupSession(f.io, f.mem, FX.SESSION);

    expect(argvs(f)).toEqual([`claude stop ${shortId(FX.SESSION)}`, `claude rm ${shortId(FX.SESSION)}`]);
    expect(f.mem.removed.has(FX.SESSION)).toBe(true);
    expect(f.mem.cleanupTries.has(FX.SESSION)).toBe(false);
  });

  it("a failed claude stop is only logged; claude rm still runs", async () => {
    const f = fakeWorld({ fails: (a) => a[1] === "stop" });

    f.mem.sessions = new Map([[FX.SESSION, "idle"]]);

    await cleanupSession(f.io, f.mem, FX.SESSION);

    expect(f.mem.removed.has(FX.SESSION)).toBe(true);
    expect(f.logs.some((l) => l.includes("claude stop"))).toBe(true);
  });

  it("a failed claude rm counts one try and leaves the id pending", async () => {
    const f = fakeWorld({ fails: (a) => a[1] === "rm" });

    f.mem.sessions = null;

    await cleanupSession(f.io, f.mem, FX.SESSION);

    expect(f.mem.cleanupTries.get(FX.SESSION)).toBe(1);
    expect(f.mem.removed.has(FX.SESSION)).toBe(false);
  });
});

describe("retryCleanups", () => {
  it("retries a pending id until MAX_CLEANUP_TRIES, then stops", async () => {
    const f = fakeWorld({ fails: (a) => a[1] === "rm" });

    f.mem.sessions = null;

    await cleanupSession(f.io, f.mem, FX.SESSION);

    for (let i = 0; i < 5; i++) {
      await retryCleanups(f.io, f.mem);
    }

    expect(f.runs.filter((r) => r.argv[1] === "rm").length).toBe(LIMITS.MAX_CLEANUP_TRIES);
    expect(f.mem.cleanupTries.get(FX.SESSION)).toBe(LIMITS.MAX_CLEANUP_TRIES);
  });

  it("skips a removed id", async () => {
    const f = fakeWorld();

    f.mem.cleanupTries.set(FX.SESSION, 1);

    f.mem.removed.add(FX.SESSION);

    await retryCleanups(f.io, f.mem);

    expect(f.runs).toEqual([]);
  });
});

describe("mergeTicket", () => {
  it("merges with --match-head-commit, records the ticket, cleans up, then closes the issue", async () => {
    const f = fakeWorld();

    f.mem.sessions = null;

    expect(await mergeTicket(f.io, f.mem, { issue: issueOf(7), claim: claimOf(7), pr: prStatus() })).toEqual({ phase: "merged", detail: undefined });

    expect(argvs(f)).toEqual([`gh pr merge 5 --merge --match-head-commit ${FX.HEAD}`, "gh pr view 5 --json state --jq .state", `claude stop ${shortId(FX.SESSION)}`, `claude rm ${shortId(FX.SESSION)}`, "gh issue view 7 --json state", "gh issue close 7 --comment Resolved by https://github.com/o/r/pull/5"]);
    expect(f.mem.merged.get(FX.SESSION)).toEqual({ issue: 7, title: "Issue 7", url: "https://github.com/o/r/issues/7", prNumber: 5, prUrl: "https://github.com/o/r/pull/5" });
    expect(argvs(f).some((a) => a.includes("--delete-branch"))).toBe(false);
  });

  it.each([
    ["not ready", prStatus({ ready: false, blockers: ["draft"] }), "merge refused: the PR is not ready"],
    ["another branch", prStatus({ headRefName: "feat/other" }), `merge refused: PR branch feat/other is not ${branchOf(7)}`],
    ["another author", prStatus({ author: "mallory" }), "merge refused: PR author mallory is not me"],
  ])("refuses %s without a call", async (_name, pr, detail) => {
    const f = fakeWorld();

    expect(await mergeTicket(f.io, f.mem, { issue: issueOf(7), claim: claimOf(7), pr })).toEqual({ phase: "attention", detail });

    expect(f.runs).toEqual([]);
  });

  it("a merge that only joined the queue is not recorded, cleaned up or closed", async () => {
    const f = fakeWorld({ prState: "OPEN" });

    expect(await mergeTicket(f.io, f.mem, { issue: issueOf(7), claim: claimOf(7), pr: prStatus() })).toEqual({ phase: "waiting", detail: "merge requested, not merged yet (merge queue?)" });

    expect(f.runs.length).toBe(2);
    expect(f.mem.merged.size).toBe(0);
  });

  it("a failed merge calls nothing else", async () => {
    const f = fakeWorld({ fails: (a) => a[2] === "merge" });

    expect(await mergeTicket(f.io, f.mem, { issue: issueOf(7), claim: claimOf(7), pr: prStatus() })).toEqual({ phase: "attention", detail: "merge failed: gh pr merge: boom" });

    expect(f.runs.length).toBe(1);
    expect(f.mem.merged.size).toBe(0);
  });
});

describe("closeIssue", () => {
  it("leaves an already closed issue alone", async () => {
    const f = fakeWorld({ issueState: { 7: "CLOSED" } });

    expect(await closeIssue(f.io, 7, "https://github.com/o/r/pull/5")).toBe(true);

    expect(argvs(f)).toEqual(["gh issue view 7 --json state"]);
  });

  it("a failed close is logged and answers false", async () => {
    const f = fakeWorld({ fails: (a) => a[2] === "close" });

    expect(await closeIssue(f.io, 7, "https://github.com/o/r/pull/5")).toBe(false);

    expect(f.logs.length).toBe(1);
  });
});
