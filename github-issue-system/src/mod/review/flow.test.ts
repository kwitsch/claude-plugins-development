import { describe, expect, it } from "vitest";
import { fakeWorld } from "../../../test/support/fake-io.ts";
import { FX, issueOf, prStatus } from "../../../test/support/ticket.fixture.ts";
import { LIMITS } from "../limits.ts";
import { startReview } from "./flow.ts";
import { REVIEW_DIFF_MAX, reviewPrompt } from "./request.ts";

type F = ReturnType<typeof fakeWorld>;

const UNREVIEWED = prStatus({ review: "none", markerOnHead: undefined, statusOnHead: "none", reviewUrl: undefined, blockers: ["not reviewed on aaaaaaa"], ready: false });
const verdict = (findings: ReadonlyArray<object>) => ({ stdout: `Done.\n${JSON.stringify({ summary: "Checked.", findings })}` });
const minor = { path: "a.ts", line: 1, severity: "minor", body: "nit" };
const blocker = { path: "a.ts", line: 1, severity: "blocker", body: "crash" };
const confidentMinor = [{ type: "choice" as const, choice: "minor", probabilities: { minor: 0.9, blocking: 0.1 } }];

const review = async (f: F) => startReview(f.io, f.mem, issueOf(7), UNREVIEWED);
const indexOf = (f: F, ...prefix: Array<string>) => f.runs.findIndex((r) => prefix.every((p, i) => r.argv[i] === p));
const status = (f: F) => f.runs.find((r) => r.argv[3] === "POST")?.argv;
const reviewStdin = (f: F) => f.runs.find((r) => r.argv[1] === "pr" && r.argv[2] === "review")?.stdin;

describe("startReview", () => {
  it("approved: the success status is posted before the approved marker review; the PR leaves reviewing", async () => {
    const f = fakeWorld();
    const job = review(f);

    expect(f.mem.reviewing.has(5)).toBe(true);

    await job;

    expect(indexOf(f, "gh", "pr", "diff", "5")).toBe(0);
    expect(indexOf(f, "gh", "api", "--method", "POST")).toBeLessThan(indexOf(f, "gh", "pr", "review", "5", "--comment", "--body-file", "-"));
    expect(status(f)).toContain("state=success");
    expect(reviewStdin(f)?.startsWith(`<!-- github-issue-system:review head=${FX.HEAD} verdict=approved -->`)).toBe(true);
    expect(f.mem.reviewing.size).toBe(0);
    expect(f.mem.lastFindings.size).toBe(0);
  });

  it("feeds the prompt on stdin; Copilot when copilot --version exits 0, detection cached", async () => {
    const f = fakeWorld();

    await review(f);

    await review(f);

    expect(f.reviews[0]).toEqual({ argv: ["copilot", "--silent", "--no-ask-user", "--no-auto-update"], input: reviewPrompt(issueOf(7), UNREVIEWED, f.w.diff) });
    expect(f.runs.filter((r) => r.argv[0] === "copilot").length).toBe(1);
  });

  it("claude -p when copilot does not run", async () => {
    const f = fakeWorld({ fails: (a) => a[0] === "copilot" });

    await review(f);

    expect(f.reviews[0]?.argv).toEqual(["claude", "-p", "--output-format", "text"]);
  });

  it("only minor findings rated minor by jev: status success, marker approved, notes counted", async () => {
    const f = fakeWorld({ reviewer: verdict([minor]), jev: [confidentMinor] });

    await review(f);

    expect(status(f)).toEqual(["gh", "api", "--method", "POST", `repos/o/r/statuses/${FX.HEAD}`, "-f", "state=success", "-f", "context=github-issue-system/review", "-f", "description=approved, 1 notes"]);
    expect(reviewStdin(f)).toContain("verdict=approved");
  });

  it("one blocking finding: status failure, marker findings; lastFindings holds only the blocking list", async () => {
    const f = fakeWorld({ reviewer: verdict([blocker, minor]), jev: [confidentMinor] });

    await review(f);

    expect(status(f)).toContain("description=1 blocking findings");
    expect(status(f)).toContain("state=failure");
    expect(reviewStdin(f)).toContain("verdict=findings");
    expect(f.mem.lastFindings.get(5)).toEqual({ head: FX.HEAD, text: "- `a.ts:1` (blocker, rule) crash" });
  });

  it("jev unavailable: a minor finding blocks", async () => {
    const f = fakeWorld({ reviewer: verdict([minor]) });

    await review(f);

    expect(f.jevInputs.length).toBe(1);
    expect(status(f)).toContain("state=failure");
  });

  it("a failed status post posts no review", async () => {
    const f = fakeWorld({ fails: (a) => a[3] === "POST" });

    await review(f);

    expect(reviewStdin(f)).toBeUndefined();
    expect(f.logs.length).toBe(1);
  });

  it("unparsable output: no verdict; the second failure on the head posts the stuck marker", async () => {
    const f = fakeWorld({ reviewer: { stdout: "I could not review this." } });

    await review(f);

    expect(f.runs.some((r) => r.argv[2] === "comment")).toBe(false);

    await review(f);

    expect(f.mem.reviewFailures.get(`5:${FX.HEAD}:answer`)).toBe(2);
    expect(f.runs.filter((r) => r.argv[2] === "comment").map((r) => r.stdin)).toEqual(["<!-- github-issue-system:stuck -->\ngithub-issue-system stopped working on this issue: reviewer gave no usable answer. Delete this comment and every claim comment of the plugin to retry."]);
    expect(status(f)).toBeUndefined();
  });

  it("a reviewer that crashed is no failure of the answer: nothing is counted, the head is retried after REVIEW_RETRY_MS", async () => {
    const f = fakeWorld({ reviewer: { error: "timed out" } });

    await review(f);

    expect(f.mem.reviewFailures.size).toBe(0);
    expect(f.mem.reviewBackoff.get(`5:${FX.HEAD}`)).toBe(FX.T0 + LIMITS.REVIEW_RETRY_MS);
    expect(f.runs.some((r) => r.argv[2] === "comment")).toBe(false);

    const runs = f.reviews.length;

    f.w.now += LIMITS.REVIEW_RETRY_MS - 1;

    await review(f);

    expect(f.reviews.length).toBe(runs);

    f.w.now += 1;
    f.w.reviewer = { stdout: FX.APPROVE };

    await review(f);

    expect(status(f)).toContain("state=success");
  });

  it("a non-zero exit of claude is a crash too, however much it printed", async () => {
    const f = fakeWorld({ reviewer: { stdout: FX.APPROVE, code: 1, stderr: "overloaded" } });

    await review(f);

    expect(f.mem.reviewFailures.size).toBe(0);
    expect(status(f)).toBeUndefined();
    expect(f.mem.reviewBackoff.has(`5:${FX.HEAD}`)).toBe(true);
  });

  it("a diff over REVIEW_DIFF_MAX posts the stuck marker without a reviewer run", async () => {
    const f = fakeWorld({ diff: "x".repeat(REVIEW_DIFF_MAX + 1) });

    await review(f);

    expect(f.reviews).toEqual([]);
    expect(f.runs.find((r) => r.argv[2] === "comment")?.stdin).toContain("diff too large for the reviewer");
  });
});

const limited = (argv: ReadonlyArray<string>) => (argv[0] === "copilot" ? { stdout: "", code: 1, stderr: "You have exceeded your premium request allowance." } : undefined);

describe("startReview: Copilot, its usage limit and the claude -p fallback", () => {
  it("a Copilot usage limit falls back to claude -p in the same attempt; the verdict is published; Copilot is paused for an hour", async () => {
    const f = fakeWorld({ reviewerFor: limited });

    await review(f);

    expect(f.reviews.map((r) => r.argv[0])).toEqual(["copilot", "claude"]);
    expect(status(f)).toContain("state=success");
    expect(f.mem.reviewFailures.size).toBe(0);
    expect(f.mem.tools).toMatchObject({ copilot: "limited", copilotUntil: FX.T0 + LIMITS.COPILOT_LIMIT_PAUSE_MS });
    expect(f.logs.some((l) => l.includes("hit a usage limit"))).toBe(true);
  });

  it("while paused only claude -p runs; after the pause Copilot is tried again and a good answer marks it available", async () => {
    const f = fakeWorld({ reviewerFor: limited });

    await review(f);

    await review(f);

    expect(f.reviews.map((r) => r.argv[0])).toEqual(["copilot", "claude", "claude"]);

    f.w.now += LIMITS.COPILOT_LIMIT_PAUSE_MS;
    f.w.reviewerFor = undefined;

    await review(f);

    expect(f.reviews.map((r) => r.argv[0])).toEqual(["copilot", "claude", "claude", "copilot"]);
    expect(f.mem.tools.copilot).toBe("ok");
  });

  it("the edge of the pause: one millisecond before it claude runs, at it Copilot does", async () => {
    const f = fakeWorld({ reviewerFor: limited });

    await review(f);

    f.w.now += LIMITS.COPILOT_LIMIT_PAUSE_MS - 1;

    await review(f);

    expect(f.reviews.map((r) => r.argv[0])).toEqual(["copilot", "claude", "claude"]);

    f.w.now += 1;

    await review(f);

    expect(f.reviews.slice(-2).map((r) => r.argv[0])).toEqual(["copilot", "claude"]);
  });

  it("another Copilot failure (a crash, or output without a verdict) pauses it for 15 minutes only", async () => {
    const f = fakeWorld({ reviewerFor: (a) => (a[0] === "copilot" ? { stdout: "Sorry, something broke.", code: 0 } : undefined) });

    await review(f);

    expect(f.reviews.map((r) => r.argv[0])).toEqual(["copilot", "claude"]);
    expect(f.mem.tools).toMatchObject({ copilot: "failing", copilotUntil: FX.T0 + LIMITS.COPILOT_FAIL_PAUSE_MS });
    expect(status(f)).toContain("state=success");
  });

  it("a Copilot limit text on stdout with exit 0 is read as a limit too", async () => {
    const f = fakeWorld({ reviewerFor: (a) => (a[0] === "copilot" ? { stdout: "Rate limit reached, try again later.", code: 0 } : undefined) });

    await review(f);

    expect(f.mem.tools.copilot).toBe("limited");
  });

  it("copilot not installed: claude -p, no pause bookkeeping", async () => {
    const f = fakeWorld({ fails: (a) => a[0] === "copilot" });

    await review(f);

    expect(f.mem.tools.copilot).toBe("missing");
    expect(f.reviews.map((r) => r.argv[0])).toEqual(["claude"]);
  });
});

describe("startReview: publishing failures are counted", () => {
  it("a failing status post counts per head; MAX_PUBLISH_FAILURES posts the stuck marker, one less does not", async () => {
    const f = fakeWorld({ fails: (a) => a[3] === "POST" });

    for (let i = 0; i < LIMITS.MAX_PUBLISH_FAILURES - 1; i++) {
      await review(f);
    }

    expect(f.runs.some((r) => r.argv[2] === "comment")).toBe(false);

    await review(f);

    expect(f.runs.find((r) => r.argv[2] === "comment")?.stdin).toContain("the review could not be published");
  });

  it("a failing gh pr review counts the same way", async () => {
    const f = fakeWorld({ fails: (a) => a[1] === "pr" && a[2] === "review" });

    for (let i = 0; i < LIMITS.MAX_PUBLISH_FAILURES; i++) {
      await review(f);
    }

    expect(f.mem.reviewFailures.get(`5:${FX.HEAD}:publish`)).toBe(LIMITS.MAX_PUBLISH_FAILURES);
    expect(f.runs.find((r) => r.argv[2] === "comment")?.stdin).toContain("the review could not be published");
  });

  it("a failing gh pr diff counts and ends in the stuck marker with its own reason", async () => {
    const f = fakeWorld({ fails: (a) => a[2] === "diff" });

    for (let i = 0; i < LIMITS.MAX_PUBLISH_FAILURES; i++) {
      await review(f);
    }

    expect(f.reviews).toEqual([]);
    expect(f.runs.find((r) => r.argv[2] === "comment")?.stdin).toContain("the PR diff could not be read");
  });

  it("the counts are per head: a new push starts again", async () => {
    const f = fakeWorld({ fails: (a) => a[3] === "POST" });

    await review(f);

    await startReview(f.io, f.mem, issueOf(7), { ...UNREVIEWED, headOid: "c".repeat(40) });

    expect([...f.mem.reviewFailures.values()]).toEqual([1, 1]);
  });
});

describe("startReview: what counts as a Copilot limit", () => {
  it("a long review that merely talks about rate limits is no limit; a short notice or any stderr limit text is", async () => {
    const prose = `${"This change adds rate limiting to the client. ".repeat(30)}No JSON verdict here.`;
    const long = fakeWorld({ reviewerFor: (a) => (a[0] === "copilot" ? { stdout: prose, code: 0 } : undefined) });

    await review(long);

    expect(long.mem.tools.copilot).toBe("failing");

    const short = fakeWorld({ reviewerFor: (a) => (a[0] === "copilot" ? { stdout: "Rate limit reached.", code: 0 } : undefined) });

    await review(short);

    expect(short.mem.tools.copilot).toBe("limited");

    const err = fakeWorld({ reviewerFor: (a) => (a[0] === "copilot" ? { stdout: prose, code: 1, stderr: "quota exceeded" } : undefined) });

    await review(err);

    expect(err.mem.tools.copilot).toBe("limited");
  });
});
