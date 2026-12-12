import { postComment } from "../github/gh.js";
import type { Issue } from "../github/issues.js";
import { stuckBody } from "../github/markers.js";
import type { PrStatus } from "../github/pr.js";
import type { Io, Memory } from "../io.js";
import { LIMITS } from "../limits.js";
import { rateFindings, severityRequest } from "../rating/severity.js";
import { cut, messageOf } from "../text.js";
import { capMap, capSet } from "../tracked.js";
import { diffFits, reviewPrompt } from "./request.js";
import { findingList, reviewBody, reviewerArgv, statusArgv, verdictOf } from "./runner.js";
import { parseReview } from "./verdict.js";

const call = { timeoutMs: LIMITS.CALL_TIMEOUT_MS };

async function stuck(io: Io, issue: Issue, reason: string) {
  if (!(await postComment(io, issue.number, stuckBody(reason)))) {
    io.log(`posting the stuck marker on #${String(issue.number)} failed (${reason})`);
  }
}

async function reviewer(io: Io, mem: Memory) {
  if (mem.hasCopilot === undefined) {
    mem.hasCopilot = (await io.run(["copilot", "--version"], call)).code === 0;
  }

  return reviewerArgv(mem.hasCopilot);
}

async function review(io: Io, mem: Memory, issue: Issue, pr: PrStatus) {
  const n = String(pr.number);
  const repo = mem.repo;

  if (repo === undefined) {
    return;
  }

  const diff = await io.run(["gh", "pr", "diff", n], call);

  if (diff.code !== 0) {
    io.log(`gh pr diff ${n} failed: ${cut(diff.stderr.trim(), 200)}`);

    return;
  }

  if (!diffFits(diff.stdout)) {
    await stuck(io, issue, "diff too large for the reviewer");

    return;
  }

  const out = await io.review(await reviewer(io, mem), reviewPrompt(issue, pr, diff.stdout));

  const parsed = "stdout" in out ? parseReview(out.stdout) : undefined;

  if (parsed === undefined) {
    const key = `${n}:${pr.headOid}`;
    const failures = (mem.reviewFailures.get(key) ?? 0) + 1;

    capMap(mem.reviewFailures, key, failures);

    io.log(`the reviewer of PR #${n} gave no usable answer: ${"error" in out ? cut(out.error, 200) : "no JSON verdict"}`);

    if (failures >= LIMITS.MAX_REVIEW_FAILURES) {
      await stuck(io, issue, "reviewer gave no usable answer");
    }

    return;
  }

  const request = severityRequest(issue.title, parsed.summary, parsed.findings);

  const answers = request === undefined ? undefined : await io.jev(request, request.questions.map(() => "choice" as const));

  const rated = rateFindings(parsed.findings, answers);

  const status = await io.run(statusArgv(repo.nameWithOwner, pr.headOid, rated), call);

  if (status.code !== 0) {
    io.log(`posting the review status of PR #${n} failed: ${cut(status.stderr.trim(), 200)}`);

    return;
  }

  if (verdictOf(rated) === "findings") {
    capMap(mem.lastFindings, pr.number, { head: pr.headOid, text: findingList(rated.filter((f) => f.blocking)) });
  }

  const posted = await io.run(["gh", "pr", "review", n, "--comment", "--body-file", "-"], { ...call, stdin: reviewBody(rated, parsed.summary, pr.headOid) });

  if (posted.code !== 0) {
    io.log(`posting the review of PR #${n} failed: ${cut(posted.stderr.trim(), 200)}`);
  }
}

/**
 * Reviews a PR head: diff, reviewer (Copilot CLI or `claude -p`, prompt on stdin), strict parse, jev rating, then
 * publishes the commit status first and the marker review second. Never throws; the PR is in `mem.reviewing` while
 * this runs (added before the first await).
 *
 * @param io - The io.
 * @param mem - The memory.
 * @param issue - The claimed issue.
 * @param pr - The PR at the head to review.
 */
export async function startReview(io: Io, mem: Memory, issue: Issue, pr: PrStatus) {
  capSet(mem.reviewing, pr.number);

  try {
    await review(io, mem, issue, pr);
  } catch (error) {
    io.log(`the review of PR #${String(pr.number)} failed: ${messageOf(error)}`);
  } finally {
    mem.reviewing.delete(pr.number);
  }
}
