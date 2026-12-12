import { postComment } from "../github/gh.js";
import type { Issue } from "../github/issues.js";
import { stuckBody } from "../github/markers.js";
import type { PrStatus } from "../github/pr.js";
import type { Io, Memory } from "../io.js";
import { LIMITS } from "../limits.js";
import { rateFindings, severityRequest } from "../rating/severity.js";
import { cut, messageOf } from "../text.js";
import { limitHit, markCopilot } from "../tools/copilot.js";
import { probeCopilot } from "../tools/probe.js";
import { reviewerOf } from "../tools/state.js";
import { capMap, capSet } from "../tracked.js";
import { diffFits, reviewPrompt } from "./request.js";
import { findingList, reviewBody, reviewerArgv, statusArgv, verdictOf } from "./runner.js";
import { parseReview } from "./verdict.js";

const call = { timeoutMs: LIMITS.CALL_TIMEOUT_MS };

// WARNING: a limit notice is short; a long review that merely talks about rate limits is no limit.
const LIMIT_TEXT_MAX = 600;

type Out = Awaited<ReturnType<Io["review"]>>;

async function stuck(io: Io, issue: Issue, reason: string) {
  if (!(await postComment(io, issue.number, stuckBody(reason)))) {
    io.log(`posting the stuck marker on #${String(issue.number)} failed (${reason})`);
  }
}

const crashed = (out: Out) => "error" in out || (out.code !== undefined && out.code !== null && out.code !== 0);

const textOf = (out: Out) => ("error" in out ? out.error : `${out.stderr ?? ""}\n${out.stdout}`);

const verdictFrom = (out: Out) => ("error" in out || crashed(out) ? undefined : parseReview(out.stdout));

async function runReviewer(io: Io, mem: Memory, prompt: string) {
  await probeCopilot(io, mem);

  const now = await io.now();

  if (reviewerOf(mem.tools, now) === "copilot") {
    const out = await io.review(reviewerArgv("copilot"), prompt);

    const parsed = verdictFrom(out);

    if (parsed !== undefined) {
      mem.tools.copilot = "ok";

      return { parsed, crashed: false, text: "" };
    }

    const text = textOf(out);
    const limited = limitHit("error" in out ? out.error : out.stderr ?? "") || (text.trim().length <= LIMIT_TEXT_MAX && limitHit(text));

    markCopilot(mem.tools, limited, now);

    io.log(`the Copilot reviewer ${limited ? "hit a usage limit" : "gave no usable answer"}, using claude -p: ${cut(text.trim(), 200)}`);
  }

  const out = await io.review(reviewerArgv("claude"), prompt);

  return { parsed: verdictFrom(out), crashed: crashed(out), text: textOf(out) };
}

async function failure(io: Io, mem: Memory, issue: Issue, key: string, kind: { slot: string; max: number; reason: string }) {
  const k = `${key}:${kind.slot}`;
  const failures = (mem.reviewFailures.get(k) ?? 0) + 1;

  capMap(mem.reviewFailures, k, failures);

  if (failures >= kind.max) {
    await stuck(io, issue, kind.reason);
  }
}

async function review(io: Io, mem: Memory, issue: Issue, pr: PrStatus) {
  const n = String(pr.number);
  const repo = mem.repo;
  const key = `${n}:${pr.headOid}`;

  if (repo === undefined || (mem.reviewBackoff.get(key) ?? 0) > (await io.now())) {
    return;
  }

  const publish = { slot: "publish", max: LIMITS.MAX_PUBLISH_FAILURES, reason: "the review could not be published" };

  const diff = await io.run(["gh", "pr", "diff", n], call);

  if (diff.code !== 0) {
    io.log(`gh pr diff ${n} failed: ${cut(diff.stderr.trim(), 200)}`);

    await failure(io, mem, issue, key, { ...publish, reason: "the PR diff could not be read" });

    return;
  }

  if (!diffFits(diff.stdout)) {
    await stuck(io, issue, "diff too large for the reviewer");

    return;
  }

  const run = await runReviewer(io, mem, reviewPrompt(issue, pr, diff.stdout));

  if (run.parsed === undefined) {
    io.log(`the reviewer of PR #${n} gave no usable answer: ${cut(run.text.trim(), 200)}`);

    if (run.crashed) {
      capMap(mem.reviewBackoff, key, (await io.now()) + LIMITS.REVIEW_RETRY_MS);
    } else {
      await failure(io, mem, issue, key, { slot: "answer", max: LIMITS.MAX_REVIEW_FAILURES, reason: "reviewer gave no usable answer" });
    }

    return;
  }

  const parsed = run.parsed;
  const request = severityRequest(issue.title, parsed.summary, parsed.findings);

  const answers = request === undefined ? undefined : await io.jev(request, request.questions.map(() => "choice" as const));

  const rated = rateFindings(parsed.findings, answers);

  const status = await io.run(statusArgv(repo.nameWithOwner, pr.headOid, rated), call);

  if (status.code !== 0) {
    io.log(`posting the review status of PR #${n} failed: ${cut(status.stderr.trim(), 200)}`);

    await failure(io, mem, issue, key, publish);

    return;
  }

  if (verdictOf(rated) === "findings") {
    capMap(mem.lastFindings, pr.number, { head: pr.headOid, text: findingList(rated.filter((f) => f.blocking)) });
  }

  const posted = await io.run(["gh", "pr", "review", n, "--comment", "--body-file", "-"], { ...call, stdin: reviewBody(rated, parsed.summary, pr.headOid) });

  if (posted.code !== 0) {
    io.log(`posting the review of PR #${n} failed: ${cut(posted.stderr.trim(), 200)}`);

    await failure(io, mem, issue, key, publish);
  }
}

/**
 * Reviews a PR head: diff, reviewer (Copilot CLI, else `claude -p`; a Copilot failure or usage limit falls back to
 * `claude -p` in the same attempt), strict parse, jev rating, then publishes the commit status first and the marker
 * review second. A crashed reviewer is retried after a pause and never counts toward the stuck cap; unusable answers
 * and failed publishing do. Never throws; the PR is in `mem.reviewing` while this runs (added before the first await).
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
