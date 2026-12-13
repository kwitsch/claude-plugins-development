import { describe, expect, it } from "vitest";
import { fakeWorld } from "../../../test/support/fake-io.ts";
import { FX, iso, issueOf } from "../../../test/support/ticket.fixture.ts";
import { claimBody } from "../github/markers.ts";
import { shortId } from "./agents.ts";
import { dispatchArgv, sessionPrompt } from "./dispatch.ts";
import { dispatchIssue } from "./launch.ts";

const ISSUE = issueOf(7, { title: "Fix crash" });
const NAME = `gis-7-${String(FX.T0 / 1000)}`;
const BRANCH = `fix/issue-7-fix-crash-${String(FX.T0 / 1000)}`;

describe("dispatchIssue", () => {
  it("re-reads the comments, starts the session with a 60 s timeout and posts the claim", async () => {
    const f = fakeWorld();

    expect(await dispatchIssue(f.io, f.mem, ISSUE)).toEqual({ state: { phase: "building", detail: undefined }, claimed: true });

    expect(f.runs[0]?.argv).toEqual(["gh", "issue", "view", "7", "--json", "comments"]);

    expect(f.runs[1]).toEqual({ argv: dispatchArgv(NAME, sessionPrompt(ISSUE, BRANCH)), stdin: undefined, timeoutMs: 60_000 });
    expect(f.runs[2]?.argv).toEqual(["claude", "agents", "--json"]);
    expect(f.runs[3]).toEqual({ argv: ["gh", "issue", "comment", "7", "--body-file", "-"], stdin: claimBody(FX.SESSION, NAME, BRANCH), timeoutMs: 30_000 });
  });

  it("does not dispatch an issue a re-read shows as claimed by the viewer", async () => {
    const f = fakeWorld({ viewComments: { 7: [{ author: { login: FX.VIEWER }, body: claimBody(FX.SESSION, "gis-7-1", BRANCH), createdAt: iso(FX.T0) }] } });

    expect((await dispatchIssue(f.io, f.mem, ISSUE)).claimed).toBe(true);

    expect(f.runs.some((r) => r.argv[1] === "--worktree")).toBe(false);
  });

  it("a non-zero exit: no claim, attention with the stderr, never retried", async () => {
    const f = fakeWorld({ fails: (a) => a[1] === "--worktree" });

    expect(await dispatchIssue(f.io, f.mem, ISSUE)).toEqual({ state: { phase: "attention", detail: `dispatch failed: claude --worktree ${NAME}: boom` }, claimed: false });

    expect(f.mem.failedDispatch.get(7)).toBe(`dispatch failed: claude --worktree ${NAME}: boom`);

    expect(f.runs.some((r) => r.argv[2] === "comment")).toBe(false);
  });

  it("no session id in the output: no claim", async () => {
    const f = fakeWorld({ dispatchOut: "started" });

    expect((await dispatchIssue(f.io, f.mem, ISSUE)).state).toEqual({ phase: "attention", detail: "dispatch failed: no session id in the output" });
  });

  it("a failed claim post stops and removes the new session", async () => {
    const f = fakeWorld({ fails: (a) => a[2] === "comment" });

    expect(await dispatchIssue(f.io, f.mem, ISSUE)).toEqual({ state: { phase: "attention", detail: "claim comment failed" }, claimed: false });

    expect(f.runs.slice(-2).map((r) => r.argv)).toEqual([
      ["claude", "stop", shortId(FX.SESSION)],
      ["claude", "rm", shortId(FX.SESSION)],
    ]);

    expect(f.mem.failedDispatch.has(7)).toBe(true);
    expect(f.mem.removed.has(FX.SESSION)).toBe(true);
  });

  it("a failed claude rm after a failed claim is queued for the cleanup retry, even though this tick's session list predates the session", async () => {
    const f = fakeWorld({ fails: (a) => a[2] === "comment" || a[1] === "rm" });

    f.mem.sessions = new Map();

    await dispatchIssue(f.io, f.mem, ISSUE);

    expect(f.runs.some((r) => r.argv[1] === "rm" && r.argv[2] === shortId(FX.SESSION))).toBe(true);
    expect(f.mem.cleanupTries.get(FX.SESSION)).toBe(1);
    expect(f.mem.removed.has(FX.SESSION)).toBe(false);
  });

  it("a dispatch that failed without an id (timeout, no UUID) still stops the session it may have started, found by its worktree name", async () => {
    const agents = JSON.stringify([{ id: "other-session", name: "unrelated", cwd: "/x/y" }, { id: FX.SESSION, name: NAME, cwd: `/repo/.claude/worktrees/${NAME}`, status: "busy" }]);
    const f = fakeWorld({ dispatchOut: "started", agents });

    expect((await dispatchIssue(f.io, f.mem, ISSUE)).state.detail).toBe("dispatch failed: no session id in the output");

    expect(f.runs.filter((r) => r.argv[0] === "claude" && (r.argv[1] === "stop" || r.argv[1] === "rm")).map((r) => r.argv)).toEqual([
      ["claude", "stop", shortId(FX.SESSION)],
      ["claude", "rm", shortId(FX.SESSION)],
    ]);
  });

  it("a worktree directory named like the session is found even when the list has no name", async () => {
    const f = fakeWorld({ fails: (a) => a[1] === "--worktree", agents: JSON.stringify([{ sessionId: FX.SESSION, cwd: `/r/.claude/worktrees/${NAME}` }]) });

    await dispatchIssue(f.io, f.mem, ISSUE);

    expect(f.runs.some((r) => r.argv[1] === "stop" && r.argv[2] === shortId(FX.SESSION))).toBe(true);
  });

  it("nothing is stopped when no listed session carries the name", async () => {
    const f = fakeWorld({ dispatchOut: "started", agents: JSON.stringify([{ id: "x", name: "other", cwd: "/o" }]) });

    await dispatchIssue(f.io, f.mem, ISSUE);

    expect(f.runs.some((r) => r.argv[1] === "stop" || r.argv[1] === "rm")).toBe(false);
  });

  it("two loops that both dispatched: the later claim removes its own session and the issue counts as claimed by the other", async () => {
    const mine = { author: { login: FX.VIEWER }, body: claimBody(FX.SESSION, NAME, BRANCH), createdAt: iso(FX.T0 + 2000) };
    const theirs = { author: { login: FX.VIEWER }, body: claimBody("11111111-1111-4111-8111-111111111111", "gis-7-1", "fix/issue-7-other"), createdAt: iso(FX.T0 + 1000) };
    const view: Record<number, Array<typeof mine>> = {};
    let reads = 0;

    Object.defineProperty(view, 7, {
      get: () => {
        reads += 1;

        return reads === 1 ? [] : [theirs, mine];
      },
    });

    const f = fakeWorld({ viewComments: view });

    expect(await dispatchIssue(f.io, f.mem, ISSUE)).toEqual({ state: { phase: "building", detail: "claimed by another loop" }, claimed: true });

    expect(f.runs.slice(-2).map((r) => r.argv)).toEqual([
      ["claude", "stop", shortId(FX.SESSION)],
      ["claude", "rm", shortId(FX.SESSION)],
    ]);
  });

  it("when this loop's claim is the earliest it keeps its session", async () => {
    const mine = { author: { login: FX.VIEWER }, body: claimBody(FX.SESSION, NAME, BRANCH), createdAt: iso(FX.T0) };
    const later = { author: { login: FX.VIEWER }, body: claimBody("11111111-1111-4111-8111-111111111111", "gis-7-9", "fix/issue-7-other"), createdAt: iso(FX.T0 + 1000) };
    const view: Record<number, Array<typeof mine>> = {};
    let reads = 0;

    Object.defineProperty(view, 7, {
      get: () => {
        reads += 1;

        return reads === 1 ? [] : [mine, later];
      },
    });

    const f = fakeWorld({ viewComments: view });

    expect((await dispatchIssue(f.io, f.mem, ISSUE)).state.detail).toBeUndefined();

    expect(f.runs.some((r) => r.argv[1] === "stop")).toBe(false);
  });

  it("a branch is unique per dispatch: the same issue dispatched later gets another branch", async () => {
    const f = fakeWorld();
    const g = fakeWorld({ now: FX.T0 + 60_000 });

    await dispatchIssue(f.io, f.mem, ISSUE);

    await dispatchIssue(g.io, g.mem, ISSUE);

    expect(f.runs.find((r) => r.argv[2] === "comment")?.stdin).not.toBe(g.runs.find((r) => r.argv[2] === "comment")?.stdin);
  });

  it("an unsafe session name refuses the dispatch", async () => {
    const f = fakeWorld({ now: 1e24 });

    expect((await dispatchIssue(f.io, f.mem, ISSUE)).state).toEqual({ phase: "attention", detail: "unsafe session name" });

    expect(f.runs.some((r) => r.argv[1] === "--worktree")).toBe(false);
  });
});

describe("dispatchIssue with the real claude --bg output", () => {
  const FULL = "bbc77d4a-2698-4430-918a-70fb5766c26e";
  const BG = "Starting background service…\nbackgrounded · bbc77d4a\n  claude stop bbc77d4a      stop this session";
  const agents = JSON.stringify([{ id: "bbc77d4a", sessionId: FULL, name: "the prompt", cwd: `/r/.claude/worktrees/${NAME}`, status: "busy" }]);

  it("claims with the full session id read from claude agents (send and the session list need it), not the short one", async () => {
    const f = fakeWorld({ dispatchOut: BG, agents });

    expect((await dispatchIssue(f.io, f.mem, ISSUE)).claimed).toBe(true);

    expect(f.runs.find((r) => r.argv[2] === "comment")?.stdin).toBe(claimBody(FULL, NAME, BRANCH));
  });

  it("falls back to the short id when the list does not show the session yet", async () => {
    const f = fakeWorld({ dispatchOut: BG, agents: "[]" });

    await dispatchIssue(f.io, f.mem, ISSUE);

    expect(f.runs.find((r) => r.argv[2] === "comment")?.stdin).toBe(claimBody("bbc77d4a", NAME, BRANCH));
  });

  it("a failed claim stops the session by the id the dispatch printed", async () => {
    const f = fakeWorld({ dispatchOut: BG, agents, fails: (a) => a[2] === "comment" });

    await dispatchIssue(f.io, f.mem, ISSUE);

    expect(f.runs.some((r) => r.argv[1] === "stop" && r.argv[2] === "bbc77d4a")).toBe(true);
  });
});
