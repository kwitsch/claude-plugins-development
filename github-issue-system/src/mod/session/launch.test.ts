import { describe, expect, it } from "vitest";
import { fakeWorld } from "../../../test/support/fake-io.ts";
import { FX, iso, issueOf } from "../../../test/support/ticket.fixture.ts";
import { claimBody } from "../github/markers.ts";
import { dispatchArgv, sessionPrompt } from "./dispatch.ts";
import { dispatchIssue } from "./launch.ts";

const ISSUE = issueOf(7, { title: "Fix crash" });
const NAME = `gis-7-${String(FX.T0 / 1000)}`;
const BRANCH = "fix/issue-7-fix-crash";

describe("dispatchIssue", () => {
  it("re-reads the comments, starts the session with a 60 s timeout and posts the claim", async () => {
    const f = fakeWorld();

    expect(await dispatchIssue(f.io, f.mem, ISSUE)).toEqual({ state: { phase: "building", detail: undefined }, claimed: true });

    expect(f.runs[0]?.argv).toEqual(["gh", "issue", "view", "7", "--json", "comments"]);

    expect(f.runs[1]).toEqual({ argv: dispatchArgv(NAME, sessionPrompt(ISSUE, BRANCH)), stdin: undefined, timeoutMs: 60_000 });
    expect(f.runs[2]).toEqual({ argv: ["gh", "issue", "comment", "7", "--body-file", "-"], stdin: claimBody(FX.SESSION, NAME, BRANCH), timeoutMs: 30_000 });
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
      ["claude", "stop", FX.SESSION],
      ["claude", "rm", FX.SESSION],
    ]);

    expect(f.mem.failedDispatch.has(7)).toBe(true);
  });

  it("an unsafe session name refuses the dispatch", async () => {
    const f = fakeWorld({ now: 1e24 });

    expect((await dispatchIssue(f.io, f.mem, ISSUE)).state).toEqual({ phase: "attention", detail: "unsafe session name" });

    expect(f.runs.some((r) => r.argv[1] === "--worktree")).toBe(false);
  });
});
