import { describe, expect, it } from "vitest";
import { fakeWorld } from "../../../test/support/fake-io.ts";
import { FX, issueOf, prStatus } from "../../../test/support/ticket.fixture.ts";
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

    expect(f.reviews[0]).toEqual({ argv: ["copilot", "-p", "-", "--silent"], input: reviewPrompt(issueOf(7), UNREVIEWED, f.w.diff) });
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

    expect(f.mem.reviewFailures.get(`5:${FX.HEAD}`)).toBe(2);
    expect(f.runs.filter((r) => r.argv[2] === "comment").map((r) => r.stdin)).toEqual(["<!-- github-issue-system:stuck -->\ngithub-issue-system stopped working on this issue: reviewer gave no usable answer. Delete this comment and the claim comment to retry."]);
    expect(status(f)).toBeUndefined();
  });

  it("a reviewer error counts as a failure", async () => {
    const f = fakeWorld({ reviewer: { error: "timed out" } });

    await review(f);

    expect(f.mem.reviewFailures.get(`5:${FX.HEAD}`)).toBe(1);
  });

  it("a diff over REVIEW_DIFF_MAX posts the stuck marker without a reviewer run", async () => {
    const f = fakeWorld({ diff: "x".repeat(REVIEW_DIFF_MAX + 1) });

    await review(f);

    expect(f.reviews).toEqual([]);
    expect(f.runs.find((r) => r.argv[2] === "comment")?.stdin).toContain("diff too large for the reviewer");
  });
});
