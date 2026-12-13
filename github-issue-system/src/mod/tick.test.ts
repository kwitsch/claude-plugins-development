import { describe, expect, it } from "vitest";
import { fakeWorld } from "../../test/support/fake-io.ts";
import type { World } from "../../test/support/fake-io.ts";
import { claimedNode, ctx, issueNode, prNode, reviewNode } from "../../test/support/nodes.ts";
import { branchOf, FX, iso } from "../../test/support/ticket.fixture.ts";
import { claimBody, reviewMarker } from "./github/markers.ts";
import { restartMemory } from "./io.ts";
import { LIMITS } from "./limits.ts";
import { shortId } from "./session/agents.ts";
import { runTick } from "./tick.ts";

type F = ReturnType<typeof fakeWorld>;

const S2 = "22222222-2222-4222-8222-222222222222";
const S9 = "99999999-9999-4999-8999-999999999999";
const B7 = branchOf(7);

async function tick(f: F) {
  const { reviews } = await runTick(f.io, f.mem);

  await Promise.all(reviews);
}

const calls = (f: F, ...prefix: Array<string>) => f.runs.filter((r) => prefix.every((p, i) => r.argv[i] === p));
const indexOf = (f: F, ...prefix: Array<string>) => f.runs.findIndex((r) => prefix.every((p, i) => r.argv[i] === p));
const rowOf = (f: F, n: number) => f.mem.rows.find((r) => r.number === n);
const listed = (...ids: Array<string>) => JSON.stringify(ids.map((id) => ({ id, status: "idle" })));
const approvedPr = (over: Parameters<typeof prNode>[2] = {}, extra: Array<unknown> = []) => prNode(5, B7, over, [ctx.status("SUCCESS"), ...extra], [reviewNode(reviewMarker(FX.HEAD, "approved"))]);
const world = (prs: World["prs"], over: Parameters<typeof fakeWorld>[0] = {}) => fakeWorld({ issues: [claimedNode(7)], branches: { [B7]: 5 }, prs, agents: listed(FX.SESSION), ...over });
const closedClaim = (n: number, sessionId: string) => ({ number: n, comments: { nodes: [{ author: { login: FX.VIEWER }, body: claimBody(sessionId, `gis-${String(n)}-1`, branchOf(n)), createdAt: iso(FX.T0) }] } });

const findingsPr = () => prNode(5, B7, {}, [ctx.status("FAILURE")], [reviewNode(reviewMarker(FX.HEAD, "findings"))]);

const rounds = (n: number) =>
  prNode(
    5,
    B7,
    {},
    [ctx.status("FAILURE")],
    Array.from({ length: n }, (_, i) => {
      const oid = i === n - 1 ? FX.HEAD : String(i).repeat(40);

      return reviewNode(reviewMarker(oid, "findings"), oid);
    }),
  );

describe("dispatch (step 5)", () => {
  it("dispatches below MAX_SESSIONS, bugs first then oldest, and queues the rest", async () => {
    const f = fakeWorld({ issues: [issueNode(1, "enhancement"), issueNode(2, "bug"), issueNode(3, "enhancement")] });

    await tick(f);

    expect(calls(f, "claude", "--worktree").map((r) => r.argv[2])).toEqual([`gis-2-${String(FX.T0 / 1000)}`, `gis-1-${String(FX.T0 / 1000)}`]);
    expect(calls(f, "gh", "issue", "comment").map((r) => r.argv[3])).toEqual(["2", "1"]);
    expect(rowOf(f, 2)?.phase).toBe("building");
    expect(rowOf(f, 3)?.phase).toBe("queued");
  });

  it("one active ticket leaves room for exactly one dispatch", async () => {
    const f = fakeWorld({ issues: [claimedNode(1), issueNode(2), issueNode(3)], agents: listed(FX.SESSION) });

    await tick(f);

    expect(calls(f, "claude", "--worktree").map((r) => r.argv[2])).toEqual([`gis-2-${String(FX.T0 / 1000)}`]);
  });

  it("no dispatch at MAX_SESSIONS", async () => {
    const f = fakeWorld({ issues: [claimedNode(1), claimedNode(2, FX.T0, S2), issueNode(3)], agents: listed(FX.SESSION, S2) });

    await tick(f);

    expect(calls(f, "claude", "--worktree")).toEqual([]);
    expect(rowOf(f, 1)?.phase).toBe("building");
    expect(rowOf(f, 3)?.phase).toBe("queued");
  });

  it("the re-read claim race: a claim seen on re-read stops the dispatch", async () => {
    const f = fakeWorld({ issues: [issueNode(4)], viewComments: { 4: [{ author: { login: FX.VIEWER }, body: claimBody(FX.SESSION, "gis-4-1", branchOf(4)), createdAt: iso(FX.T0) }] } });

    await tick(f);

    expect(calls(f, "claude", "--worktree")).toEqual([]);
  });

  it("a claim post failure removes the new session and the issue is not dispatched again", async () => {
    const f = fakeWorld({ issues: [issueNode(4)], fails: (a) => a[1] === "issue" && a[2] === "comment" });

    await tick(f);

    expect(calls(f, "claude", "stop", shortId(FX.SESSION)).length).toBe(1);
    expect(calls(f, "claude", "rm", shortId(FX.SESSION)).length).toBe(1);
    expect(rowOf(f, 4)).toMatchObject({ phase: "attention", detail: "claim comment failed" });

    await tick(f);

    expect(calls(f, "claude", "--worktree").length).toBe(1);
    expect(rowOf(f, 4)).toMatchObject({ phase: "attention", detail: "claim comment failed" });
  });
});

describe("review trigger (step 4.4)", () => {
  it("reviews a new head once; the published review read back from the PR's reviews is not reviewed again", async () => {
    const f = world({ 5: prNode(5, B7) });

    await tick(f);

    expect(f.reviews.length).toBe(1);
    expect(rowOf(f, 7)?.phase).toBe("reviewing");

    const body = calls(f, "gh", "pr", "review")[0]?.stdin ?? "";

    expect(body.startsWith(reviewMarker(FX.HEAD, "approved"))).toBe(true);

    f.w.prs[5] = prNode(5, B7, {}, [ctx.status("SUCCESS")], [reviewNode(body)]);

    await tick(f);

    expect(f.reviews.length).toBe(1);
    expect(calls(f, "gh", "pr", "merge").length).toBe(1);
  });

  it("at most MAX_REVIEWS reviewers at once; the rest wait", async () => {
    const f = fakeWorld({
      issues: [claimedNode(1), claimedNode(2), claimedNode(3)],
      branches: { [branchOf(1)]: 11, [branchOf(2)]: 12, [branchOf(3)]: 13 },
      prs: { 11: prNode(11, branchOf(1)), 12: prNode(12, branchOf(2)), 13: prNode(13, branchOf(3)) },
      reviewGate: new Promise<void>(() => {}),
    });

    const { reviews } = await runTick(f.io, f.mem);

    expect(reviews.length).toBe(LIMITS.MAX_REVIEWS);
    expect(f.mem.reviewing.size).toBe(LIMITS.MAX_REVIEWS);
    expect(rowOf(f, 3)).toMatchObject({ phase: "waiting", detail: "review queued" });
  });

  it("an approved marker without the status re-posts the status, no reviewer run", async () => {
    const f = world({ 5: prNode(5, B7, {}, [], [reviewNode(reviewMarker(FX.HEAD, "approved"))]) });

    await tick(f);

    expect(f.reviews).toEqual([]);
    expect(calls(f, "gh", "api", "--method", "POST").map((r) => r.argv)).toEqual([["gh", "api", "--method", "POST", `repos/o/r/statuses/${FX.HEAD}`, "-f", "state=success", "-f", "context=github-issue-system/review", "-f", "description=approved"]]);
    expect(rowOf(f, 7)?.phase).toBe("reviewing");
  });
});

describe("signals (steps 4.5-4.8)", () => {
  it("sends the head's blocking findings once, and again after a failed delivery", async () => {
    const f = world({ 5: findingsPr() }, { delivered: false });

    f.mem.lastFindings.set(5, { head: FX.HEAD, text: "- `a.ts:3` (major, rule) null deref" });

    await tick(f);

    expect(rowOf(f, 7)).toMatchObject({ phase: "attention", detail: "signal not delivered: session not running" });

    f.w.delivered = true;

    await tick(f);

    await tick(f);

    expect(f.sent.length).toBe(2);
    expect(f.sent[1]?.sessionId).toBe(FX.SESSION);
    expect(f.sent[1]?.text).toContain("- `a.ts:3` (major, rule) null deref");
    expect(rowOf(f, 7)?.phase).toBe("fixing");
  });

  it("after a restart the findings signal points at the review URL", async () => {
    const f = world({ 5: findingsPr() });

    await tick(f);

    expect(f.sent[0]?.text).toContain("Read them in the review: https://github.com/o/r/pull/5#pullrequestreview-1.");
  });

  it("failed checks are signalled once per head", async () => {
    const f = world({ 5: approvedPr({}, [ctx.check("ci", "COMPLETED", "FAILURE")]) });

    await tick(f);

    await tick(f);

    expect(f.sent.length).toBe(1);
    expect(f.sent[0]?.text).toContain("checks failed on PR #5");
    expect(f.sent[0]?.text).toContain(": ci.");
    expect(rowOf(f, 7)?.phase).toBe("checks");
  });

  it("a conflict is signalled with the default branch", async () => {
    const f = world({ 5: approvedPr({ mergeable: "CONFLICTING" }) });

    await tick(f);

    expect(f.sent[0]?.text).toContain("Merge origin/main into the branch; no rebase, no force push.");
    expect(rowOf(f, 7)?.phase).toBe("conflict");
  });

  it("a human change request asks for attention and sends no signal", async () => {
    const f = world({ 5: prNode(5, B7, {}, [ctx.status("SUCCESS")], [reviewNode(reviewMarker(FX.HEAD, "approved")), reviewNode("Please change", FX.HEAD, "alice", "CHANGES_REQUESTED")]) });

    await tick(f);

    expect(rowOf(f, 7)).toMatchObject({ phase: "attention", detail: "changes requested by alice: dismiss or approve on GitHub" });
    expect(f.sent).toEqual([]);
    expect(calls(f, "gh", "pr", "merge")).toEqual([]);
  });
});

describe("stuck rules", () => {
  it("MAX_ROUNDS findings rounds mark the ticket stuck; one round less still signals", async () => {
    const f = world({ 5: rounds(LIMITS.MAX_ROUNDS) });

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")[0]?.stdin).toContain("3 review rounds without approval");
    expect(f.sent).toEqual([]);
    expect(rowOf(f, 7)?.phase).toBe("stuck");

    const g = world({ 5: rounds(LIMITS.MAX_ROUNDS - 1) });

    await tick(g);

    expect(g.sent.length).toBe(1);
  });

  it("a PR that is not ready for STUCK_AFTER_MS since the loop first saw its head is stuck; at the limit it waits", async () => {
    const f = world({ 5: approvedPr({}, [ctx.check("ci", "IN_PROGRESS")]) });

    await tick(f);

    expect(rowOf(f, 7)).toMatchObject({ phase: "waiting", detail: "checks running: ci" });

    f.w.now = FX.T0 + LIMITS.STUCK_AFTER_MS;

    await tick(f);

    expect(rowOf(f, 7)?.phase).toBe("waiting");

    f.w.now += 1;

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")[0]?.stdin).toContain("no progress for 2 h: checks running: ci");
  });

  it("an old head commit alone is no reason: a restarted loop gives the PR its 2 h from its first sight", async () => {
    const f = world({ 5: approvedPr({}, [ctx.check("ci", "IN_PROGRESS")]) }, { now: FX.T0 + 10 * LIMITS.STUCK_AFTER_MS });

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")).toEqual([]);
    expect(rowOf(f, 7)?.phase).toBe("waiting");
  });

  it("mergeable UNKNOWN never counts toward the stuck rule", async () => {
    const f = world({ 5: prNode(5, B7, { mergeable: "UNKNOWN" }, [ctx.status("SUCCESS")], [reviewNode(reviewMarker(FX.HEAD, "approved"))]) });

    await tick(f);

    f.w.now += 10 * LIMITS.STUCK_AFTER_MS;

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")).toEqual([]);
    expect(rowOf(f, 7)?.phase).toBe("waiting");
  });

  it("no PR and the session gone: stuck only past NO_PR_GRACE_MS after it was first seen missing", async () => {
    const f = fakeWorld({ issues: [claimedNode(7)], agents: "[]", now: FX.T0 });

    await tick(f);

    expect(rowOf(f, 7)?.phase).toBe("building");

    f.w.now = FX.T0 + LIMITS.NO_PR_GRACE_MS;

    await tick(f);

    expect(rowOf(f, 7)?.phase).toBe("building");

    f.w.now += 1;

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")[0]?.stdin).toContain("session ended without a PR");
  });

  it("a session that is listed but finished its turn (state done) without a PR has ended: the short grace applies", async () => {
    const done = JSON.stringify([{ id: "s", sessionId: FX.SESSION, status: "idle", state: "done" }]);
    const f = fakeWorld({ issues: [claimedNode(7)], agents: done, now: FX.T0 });

    await tick(f);

    f.w.now = FX.T0 + LIMITS.NO_PR_GRACE_MS;

    await tick(f);

    expect(rowOf(f, 7)).toMatchObject({ phase: "building", detail: "session ended, waiting for a PR" });

    f.w.now += 1;

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")[0]?.stdin).toContain("session ended without a PR");
  });

  it("the grace starts when the session is first missing, not at the claim: a long-running session that ends gets the full grace", async () => {
    const f = fakeWorld({ issues: [claimedNode(7)], agents: JSON.stringify([{ id: FX.SESSION, status: "busy" }]), now: FX.T0 });

    await tick(f);

    f.w.now = FX.T0 + 5 * LIMITS.NO_PR_GRACE_MS;
    f.w.agents = "[]";

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")).toEqual([]);
    expect(rowOf(f, 7)).toMatchObject({ phase: "building", detail: "session ended, waiting for a PR" });
  });

  it("an idle listed session without a PR holds its slot, then goes stuck after STUCK_AFTER_MS; a busy turn resets it", async () => {
    const idle = JSON.stringify([{ id: FX.SESSION, status: "idle" }]);
    const f = fakeWorld({ issues: [claimedNode(7)], agents: idle, now: FX.T0 });

    await tick(f);

    f.w.now = FX.T0 + LIMITS.STUCK_AFTER_MS;

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")).toEqual([]);
    expect(rowOf(f, 7)).toMatchObject({ phase: "building", detail: "session idle, no PR yet" });

    f.w.agents = JSON.stringify([{ id: FX.SESSION, status: "busy" }]);
    f.w.now += 1;

    await tick(f);

    f.w.agents = idle;
    f.w.now += 1;

    await tick(f);

    f.w.now += LIMITS.STUCK_AFTER_MS;

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")).toEqual([]);

    f.w.now += 1;

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")[0]?.stdin).toContain("session idle without a PR");
  });

  for (
    const [label, agents] of [
      ["exit 1", null],
      ["unparsable stdout", "not json"],
    ] as const
  ) {
    it(`an unknown session list (${label}) past the grace: no stuck marker, no sweep, phase building`, async () => {
      const f = fakeWorld({ issues: [claimedNode(7)], agents, closed: [closedClaim(9, S9)], now: FX.T0 + LIMITS.NO_PR_GRACE_MS + 1 });

      await tick(f);

      expect(rowOf(f, 7)).toMatchObject({ phase: "building", detail: "session state unknown" });
      expect(calls(f, "gh", "issue", "comment")).toEqual([]);
      expect(f.runs.some((r) => r.argv.some((a) => a.includes("states:CLOSED")))).toBe(false);
      expect(calls(f, "claude", "rm")).toEqual([]);
    });
  }

  it("a GitHub outage marks nothing stuck and shows the error", async () => {
    const f = fakeWorld({ issues: [claimedNode(7)], agents: "[]", now: FX.T0 + LIMITS.NO_PR_GRACE_MS + 1, fails: (a) => a[2] === "graphql" });

    await tick(f);

    expect(f.mem.lastError).toContain("gh api graphql failed (exit 1)");
    expect(calls(f, "gh", "issue", "comment")).toEqual([]);
    expect(f.draws.length).toBe(1);
    expect(f.mem.paneText).toContain("error: gh api graphql failed");
  });
});

describe("PR lookup", () => {
  it("ignores a foreign or cross-repository PR on the claimed branch", async () => {
    const f = world({ 5: approvedPr() });
    const run = f.io.run;

    f.io.run = async (argv, init) => (argv[1] === "pr" && argv[2] === "list" ? { code: 0, stdout: JSON.stringify([{ number: 5, author: { login: "mallory" }, isCrossRepository: true }]), stderr: "" } : run(argv, init));

    await tick(f);

    expect(calls(f, "gh", "pr", "merge")).toEqual([]);
    expect(rowOf(f, 7)?.prNumber).toBeUndefined();
  });
});

describe("merge and cleanup", () => {
  it("merges a ready PR with --match-head-commit; claude stop and rm run before the issue close", async () => {
    const f = world({ 5: approvedPr() });

    await tick(f);

    expect(calls(f, "gh", "pr", "merge")[0]?.argv).toEqual(["gh", "pr", "merge", "5", "--merge", "--match-head-commit", FX.HEAD]);

    const merge = indexOf(f, "gh", "pr", "merge");
    const stop = indexOf(f, "claude", "stop", shortId(FX.SESSION));
    const rm = indexOf(f, "claude", "rm", shortId(FX.SESSION));
    const view = indexOf(f, "gh", "issue", "view", "7", "--json", "state");
    const close = indexOf(f, "gh", "issue", "close", "7");

    expect(merge).toBeGreaterThan(-1);
    expect(merge < stop && stop < rm && rm < view && view < close).toBe(true);
    expect(rowOf(f, 7)?.phase).toBe("merged");
  });

  it("a failed merge calls neither claude stop nor claude rm", async () => {
    const f = world({ 5: approvedPr() }, { fails: (a) => a[2] === "merge" });

    await tick(f);

    expect(calls(f, "claude", "stop")).toEqual([]);
    expect(calls(f, "claude", "rm")).toEqual([]);
    expect(rowOf(f, 7)).toMatchObject({ phase: "attention", detail: "merge failed: gh pr merge: boom" });
  });

  it("merges only on the claimed branch", async () => {
    const f = world({ 5: prNode(5, "feat/other", {}, [ctx.status("SUCCESS")], [reviewNode(reviewMarker(FX.HEAD, "approved"))]) });

    await tick(f);

    expect(calls(f, "gh", "pr", "merge")).toEqual([]);
    expect(rowOf(f, 7)?.detail).toBe(`merge refused: PR branch feat/other is not ${B7}`);
  });

  it("a failed claude rm is retried from memory after the issue is gone, up to 3 tries; then cleanup failed", async () => {
    const f = world({ 5: approvedPr() }, { fails: (a) => a[0] === "claude" && a[1] === "rm" });

    await tick(f);

    f.w.issues = [];
    f.w.agents = null;

    await tick(f);

    await tick(f);

    await tick(f);

    expect(calls(f, "claude", "rm", shortId(FX.SESSION)).length).toBe(LIMITS.MAX_CLEANUP_TRIES);
    expect(rowOf(f, 7)).toMatchObject({ phase: "attention", detail: `cleanup failed: run claude rm ${shortId(FX.SESSION)}` });
  });

  it("a claude rm that succeeds on try 2 stops the retries", async () => {
    let rmCalls = 0;
    const f = world({ 5: approvedPr() }, { fails: (a) => a[1] === "rm" && ++rmCalls === 1 });

    await tick(f);

    f.w.issues = [];
    f.w.agents = null;

    await tick(f);

    await tick(f);

    expect(calls(f, "claude", "rm", shortId(FX.SESSION)).length).toBe(2);
    expect(f.mem.removed.has(FX.SESSION)).toBe(true);
    expect(rowOf(f, 7)?.phase).toBe("merged");
  });

  it("the next tick still draws the merged ticket from memory", async () => {
    const f = world({ 5: approvedPr() });

    await tick(f);

    f.w.issues = [];

    await tick(f);

    expect(rowOf(f, 7)).toMatchObject({ phase: "merged", prNumber: 5, prUrl: "https://github.com/o/r/pull/5" });
  });

  it("restart, PR merged by hand: a known list without the session marks it removed without claude rm", async () => {
    const f = world({ 5: prNode(5, B7, { state: "MERGED" }) }, { agents: "[]" });

    await tick(f);

    expect(calls(f, "claude", "rm")).toEqual([]);
    expect(f.mem.removed.has(FX.SESSION)).toBe(true);
    expect(rowOf(f, 7)?.phase).toBe("merged");
    expect(calls(f, "gh", "issue", "close").length).toBe(1);
  });

  it("restart, PR merged by hand: a listed session gets claude stop and rm", async () => {
    const f = world({ 5: prNode(5, B7, { state: "MERGED" }) });

    await tick(f);

    expect(calls(f, "claude", "stop", shortId(FX.SESSION)).length).toBe(1);
    expect(calls(f, "claude", "rm", shortId(FX.SESSION)).length).toBe(1);
  });

  it("a failed issue close is retried through the merged-PR path without a second cleanup", async () => {
    const f = world({ 5: approvedPr() }, { fails: (a) => a[1] === "issue" && a[2] === "close" });

    await tick(f);

    f.w.prs[5] = prNode(5, B7, { state: "MERGED" });

    f.w.fails = () => false;

    await tick(f);

    expect(calls(f, "gh", "issue", "close").length).toBe(2);
    expect(calls(f, "claude", "rm").length).toBe(1);
  });
});

describe("sweep (step 6)", () => {
  it("cleans a listed session of a closed claimed issue", async () => {
    const f = fakeWorld({ closed: [closedClaim(9, S9)], agents: listed(S9) });

    await tick(f);

    expect(calls(f, "claude", "rm", shortId(S9)).length).toBe(1);
  });

  it("is skipped while the session list is unknown", async () => {
    const f = fakeWorld({ closed: [closedClaim(9, S9)], agents: null });

    await tick(f);

    expect(calls(f, "claude", "rm")).toEqual([]);
  });

  it("never cleans the same id twice after a post-merge cleanup", async () => {
    const f = world({ 5: approvedPr() });

    await tick(f);

    f.w.issues = [];
    f.w.closed = [closedClaim(7, FX.SESSION)];

    await tick(f);

    expect(calls(f, "claude", "rm", shortId(FX.SESSION)).length).toBe(1);
  });
});

describe("priorities (step 7)", () => {
  it("asks jev for at most PRIORITY_PER_TICK listed tickets per tick; no answer stores the rule value", async () => {
    const choice = [{ type: "choice" as const, choice: "low", probabilities: { high: 0.1, normal: 0.1, low: 0.8 } }];
    const f = fakeWorld({ issues: [issueNode(1), issueNode(2), issueNode(3)], dispatchOut: "no id", jev: [choice] });

    await tick(f);

    expect(f.jevInputs.length).toBe(LIMITS.PRIORITY_PER_TICK);
    expect(f.mem.priorities.get(1)).toEqual({ level: "low", source: "jev" });
    expect(f.mem.priorities.get(2)).toEqual({ level: "high", source: "rule" });
    expect(f.mem.priorities.has(3)).toBe(false);

    await tick(f);

    expect(f.jevInputs.length).toBe(3);
    expect(rowOf(f, 1)?.priority).toEqual({ level: "low", source: "jev" });
  });
});

describe("tick guard", () => {
  it("does nothing while a tick runs", async () => {
    const f = fakeWorld();

    f.mem.ticking = true;

    await tick(f);

    expect(f.runs).toEqual([]);
  });
});

const two = (over: Parameters<typeof fakeWorld>[0] = {}) =>
  fakeWorld({
    issues: [claimedNode(7), claimedNode(8, FX.T0, S2)],
    branches: { [B7]: 5, [branchOf(8)]: 6 },
    prs: { 5: approvedPr(), 6: prNode(6, branchOf(8), {}, [ctx.status("SUCCESS")], [reviewNode(reviewMarker(FX.HEAD, "approved"))]) },
    agents: listed(FX.SESSION, S2),
    ...over,
  });

const stuckNode = (n: number, sid: string) => {
  const node = claimedNode(n, FX.T0, sid);

  node.comments.nodes.push({ author: { login: FX.VIEWER }, body: "<!-- github-issue-system:stuck -->\nstuck: no progress", createdAt: iso(FX.T0) });

  return node;
};

describe("one failing ticket, slots of stuck tickets, pages and the tool state", () => {
  it("a ticket whose PR lookup throws shows needs attention with the error; the other tickets are handled; no stuck marker is posted", async () => {
    const f = two({ fails: (a) => a[1] === "pr" && a[2] === "list" && a.includes(B7) });

    await tick(f);

    expect(rowOf(f, 7)).toMatchObject({ phase: "attention" });
    expect(rowOf(f, 7)?.detail).toContain("error: ");
    expect(rowOf(f, 8)?.phase).not.toBe("attention");
    expect(calls(f, "gh", "issue", "comment")).toEqual([]);
    expect(f.logs.some((l) => l.startsWith("ticket #7 failed:"))).toBe(true);
    expect(f.mem.lastError).toBeUndefined();
  });

  it("a stuck ticket whose session is still working keeps its slot; a finished or gone session frees it", async () => {
    const busy = JSON.stringify([{ id: "s1", sessionId: FX.SESSION, status: "busy", state: "working" }, { id: "s2", sessionId: S2, status: "busy", state: "working" }]);
    const finished = JSON.stringify([{ id: "s1", sessionId: FX.SESSION, status: "idle", state: "done" }, { id: "s2", sessionId: S2, status: "idle", state: "done" }]);
    const world3 = (agents: string) => fakeWorld({ issues: [stuckNode(7, FX.SESSION), stuckNode(8, S2), issueNode(9)], agents, branches: {} });

    const f = world3(busy);

    await tick(f);

    expect(calls(f, "claude", "--worktree")).toEqual([]);
    expect(rowOf(f, 9)?.phase).toBe("queued");

    for (const agents of [finished, "[]"]) {
      const g = world3(agents);

      await tick(g);

      expect(calls(g, "claude", "--worktree").length).toBe(1);
    }
  });

  it("issues are read page by page through the end cursor; an issue with an unreadable comment list is not dispatched", async () => {
    const hidden = { ...issueNode(3), comments: { nodes: [], pageInfo: { hasPreviousPage: true } } };

    const f = fakeWorld({ issuePages: [[issueNode(1)], [hidden], [issueNode(2)]] });

    await tick(f);

    const graphql = calls(f, "gh", "api", "graphql").filter((r) => !r.argv.some((a) => a.includes("states:CLOSED")) && r.argv.some((a) => a.includes("issues(states:OPEN")));

    expect(graphql.map((r) => r.argv.find((a) => a.startsWith("after=")))).toEqual([undefined, "after=c1", "after=c2"]);
    expect(rowOf(f, 3)).toMatchObject({ phase: "attention", detail: "too many comments to read the claim marker" });
    expect(calls(f, "claude", "--worktree").map((r) => r.argv[2]?.startsWith("gis-3-"))).not.toContain(true);
    expect(rowOf(f, 2)).toBeDefined();
  });

  it("the pane carries the tool line: gh, copilot and the reviewer in use", async () => {
    const f = fakeWorld({});

    await tick(f);

    expect(f.mem.paneText).toContain("gh: available · copilot: available · reviewer: copilot");
  });

  it("gh unavailable ends the tick before any call, with the reason in the error and the tool line", async () => {
    const f = fakeWorld({ fails: (a) => a[0] === "gh" && a[1] === "api" && a[2] === "user" });

    await tick(f);

    expect(f.mem.lastError).toContain("gh is unavailable");
    expect(f.mem.paneText).toContain(String.raw`gh: unavailable \(gh api user: boom\)`);
    expect(calls(f, "claude")).toEqual([]);
  });
});

describe("a loop stopped and started again", () => {
  it("does not mark a PR stuck for the time it was off: restartMemory gives its head a new first sight", async () => {
    const f = world({ 5: approvedPr({}, [ctx.check("ci", "IN_PROGRESS")]) });

    await tick(f);

    f.w.now += 3 * LIMITS.STUCK_AFTER_MS;

    restartMemory(f.mem);

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")).toEqual([]);

    f.w.now += LIMITS.STUCK_AFTER_MS + 1;

    await tick(f);

    expect(calls(f, "gh", "issue", "comment")[0]?.stdin).toContain("no progress for 2 h");
  });

  it("a reviewer that keeps crashing shows when the next try is", async () => {
    const f = world({ 5: prNode(5, B7, {}, [ctx.status("SUCCESS")], []) }, { reviewer: { error: "overloaded" } });

    await tick(f);

    f.w.now += 60_000;

    await tick(f);

    expect(rowOf(f, 7)).toMatchObject({ phase: "reviewing" });
    expect(rowOf(f, 7)?.detail).toMatch(/^the reviewer is unavailable, trying again at \d\d:\d\d UTC$/);
  });
});

describe("slots with an unknown session list, and cleanups nobody sees", () => {
  it("a stuck ticket keeps its slot while the session list is unknown (it may still be running)", async () => {
    const f = fakeWorld({ issues: [stuckNode(7, FX.SESSION), stuckNode(8, S2), issueNode(9)], agents: null, branches: {} });

    await tick(f);

    expect(calls(f, "claude", "--worktree")).toEqual([]);
  });

  it("a stray session whose cleanup ran out of tries is named in the pane header, once and without a ticket", async () => {
    const f = fakeWorld({});

    f.mem.cleanupTries.set("bbc77d4a-2698-4430-918a-70fb5766c26e", LIMITS.MAX_CLEANUP_TRIES);

    await tick(f);

    expect(f.mem.paneText).toContain("cleanup failed: run claude rm bbc77d4a");
    expect(f.mem.paneText).not.toContain("bbc77d4a-2698");
  });
});
