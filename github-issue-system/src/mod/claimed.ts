import { ghJson, graphqlArgv, postComment } from "./github/gh.js";
import type { Claim, Issue } from "./github/issues.js";
import { at, num } from "./github/json.js";
import { stuckBody } from "./github/markers.js";
import { readPr } from "./github/pr.js";
import type { PrStatus } from "./github/pr.js";
import { PR_QUERY } from "./github/queries.js";
import type { Io, Memory } from "./io.js";
import { LIMITS } from "./limits.js";
import { cleanupSession, closeIssue, mergeTicket } from "./merge.js";
import { ticketPhase } from "./phase.js";
import type { Phase, TicketState } from "./phase.js";
import { startReview } from "./review/flow.js";
import { statusArgv } from "./review/runner.js";
import { shortId } from "./session/agents.js";
import { checksSignal, conflictSignal, findingsSignal } from "./session/signal.js";
import { cut } from "./text.js";
import { capMap } from "./tracked.js";

const call = { timeoutMs: LIMITS.CALL_TIMEOUT_MS };

const done = (state: TicketState, pr?: PrStatus, review?: Promise<void>) => ({ state, pr, review });

async function findPr(io: Io, mem: Memory, branch: string) {
  const repo = mem.repo;

  if (repo === undefined) {
    throw new Error("the repository is not resolved");
  }

  const list = await ghJson(io, ["gh", "pr", "list", "--state", "all", "--head", branch, "--json", "number,author,isCrossRepository"]);

  const own: ReadonlyArray<unknown> = Array.isArray(list) ? list.filter((p: unknown) => at(p, "isCrossRepository") === false && at(p, "author", "login") === mem.viewer) : [];
  const first: unknown = own[0];
  const number = num(at(first, "number"));

  if (number === undefined) {
    return undefined;
  }

  const pr = readPr(await ghJson(io, graphqlArgv(PR_QUERY, { owner: repo.owner, name: repo.name, n: number })), mem.viewer);

  if (pr === undefined) {
    throw new Error(`PR #${String(number)} could not be read`);
  }

  return pr;
}

async function markStuck(io: Io, issue: Issue, reason: string) {
  if (!(await postComment(io, issue.number, stuckBody(reason)))) {
    throw new Error(`posting the stuck marker on #${String(issue.number)} failed`);
  }

  return ticketPhase("stuck", reason);
}

async function noPr(io: Io, mem: Memory, issue: Issue, claim: Claim, now: number) {
  if (mem.sessions === null) {
    return ticketPhase("building", "session state unknown");
  }

  const id = claim.sessionId;
  const status = mem.sessions.get(id);

  if (status === "busy" || status === "waiting") {
    mem.sessionGone.delete(id);

    return status === "waiting" ? ticketPhase("attention", `the session waits for input: claude attach ${shortId(id)}`) : ticketPhase("building");
  }

  const since = mem.sessionGone.get(id) ?? now;

  capMap(mem.sessionGone, id, since);

  const ended = status === undefined || status === "done";

  // WARNING: a listed idle session may be waiting for a background workflow of its own, so it gets the long grace of a quiet PR; an unlisted or finished (state done) one has ended.
  if (now - since > (ended ? LIMITS.NO_PR_GRACE_MS : LIMITS.STUCK_AFTER_MS)) {
    return markStuck(io, issue, ended ? "session ended without a PR" : "session idle without a PR");
  }

  return ticketPhase("building", ended ? "session ended, waiting for a PR" : "session idle, no PR yet");
}

async function signalOnce(io: Io, mem: Memory, pr: PrStatus, claim: Claim, signal: { kind: string; text: string; phase: Phase }) {
  const key = `${pr.headOid}:${signal.kind}`;

  if (mem.signalled.get(pr.number) === key) {
    return ticketPhase(signal.phase);
  }

  const sent = await io.send(claim.sessionId, signal.text);

  if (!sent.isDelivered) {
    return ticketPhase("attention", `signal not delivered: ${cut(sent.reason, 200)}`);
  }

  capMap(mem.signalled, pr.number, key);

  return ticketPhase(signal.phase);
}

async function afterMerge(io: Io, mem: Memory, issue: Issue, claim: Claim, pr: PrStatus) {
  const id = claim.sessionId;

  if (!mem.removed.has(id) && !mem.cleanupTries.has(id)) {
    await cleanupSession(io, mem, id);
  }

  capMap(mem.merged, id, { issue: issue.number, title: issue.title, url: issue.url, prNumber: pr.number, prUrl: pr.url });

  await closeIssue(io, issue.number, pr.url);

  return ticketPhase("merged");
}

async function repostStatus(io: Io, mem: Memory, pr: PrStatus) {
  const repo = mem.repo;

  if (repo !== undefined) {
    const r = await io.run(statusArgv(repo.nameWithOwner, pr.headOid, []), call);

    if (r.code !== 0) {
      io.log(`re-posting the review status of PR #${String(pr.number)} failed: ${cut(r.stderr.trim(), 200)}`);
    }
  }

  return ticketPhase("reviewing", "re-posting the review status");
}

async function gate(io: Io, mem: Memory, issue: Issue, claim: Claim, pr: PrStatus, now: number) {
  const seen = mem.headSeen.get(pr.headOid) ?? now;

  capMap(mem.headSeen, pr.headOid, seen);

  if (!pr.ready && pr.mergeable !== "UNKNOWN" && now - seen > LIMITS.STUCK_AFTER_MS) {
    return markStuck(io, issue, `no progress for 2 h: ${pr.blockers.join("; ")}`);
  }

  if (pr.review === "findings") {
    if (pr.findingsRounds >= LIMITS.MAX_ROUNDS) {
      return markStuck(io, issue, `${String(LIMITS.MAX_ROUNDS)} review rounds without approval`);
    }

    const kept = mem.lastFindings.get(pr.number);

    return signalOnce(io, mem, pr, claim, { kind: "findings", text: findingsSignal(pr, kept?.head === pr.headOid ? kept.text : undefined, pr.reviewUrl), phase: "fixing" });
  }

  if (pr.failed.length > 0) {
    return signalOnce(io, mem, pr, claim, { kind: "checks", text: checksSignal(pr, pr.failed), phase: "checks" });
  }

  if (pr.mergeable === "CONFLICTING") {
    return signalOnce(io, mem, pr, claim, { kind: "conflict", text: conflictSignal(pr, mem.repo?.defaultBranch ?? "main"), phase: "conflict" });
  }

  if (pr.changesRequestedBy.length > 0) {
    return ticketPhase("attention", `changes requested by ${pr.changesRequestedBy.join(", ")}: dismiss or approve on GitHub`);
  }

  if (pr.ready) {
    return mergeTicket(io, mem, { issue, claim, pr });
  }

  return ticketPhase("waiting", pr.blockers[0]);
}

/**
 * Tick step 4 for one claimed open issue; the first matching state wins: PR merged → cleanup, record, close; stuck;
 * no PR yet; review trigger or status repair; then the gate (2 h stuck rule, findings, checks, conflict, human change
 * request, merge, waiting).
 *
 * @param io - The io.
 * @param mem - The memory.
 * @param issue - The issue.
 * @param claim - Its claim (the branch is read from here, never rebuilt).
 * @param now - The tick's time.
 * @returns The ticket state, the PR and a review job started for it.
 */
export async function handleClaimed(io: Io, mem: Memory, issue: Issue, claim: Claim, now: number) {
  const pr = await findPr(io, mem, claim.branch);

  if (pr?.state === "MERGED") {
    return done(await afterMerge(io, mem, issue, claim, pr), pr);
  }

  if (issue.stuck !== undefined) {
    return done(ticketPhase("stuck", issue.stuck), pr);
  }

  if (pr === undefined) {
    return done(await noPr(io, mem, issue, claim, now));
  }

  if (pr.state === "OPEN" && mem.reviewing.has(pr.number)) {
    return done(ticketPhase("reviewing"), pr);
  }

  if (pr.state === "OPEN" && pr.markerOnHead === undefined) {
    const retryAt = mem.reviewBackoff.get(`${String(pr.number)}:${pr.headOid}`);

    if (retryAt !== undefined && retryAt > now) {
      return done(ticketPhase("reviewing", `the reviewer is unavailable, trying again at ${new Date(retryAt).toISOString().slice(11, 16)} UTC`), pr);
    }

    if (mem.reviewing.size >= LIMITS.MAX_REVIEWS) {
      return done(ticketPhase("waiting", "review queued"), pr);
    }

    return done(ticketPhase("reviewing"), pr, startReview(io, mem, issue, pr));
  }

  if (pr.state === "OPEN" && pr.markerOnHead === "approved" && pr.statusOnHead !== "success") {
    return done(await repostStatus(io, mem, pr), pr);
  }

  return done(await gate(io, mem, issue, claim, pr, now), pr);
}
