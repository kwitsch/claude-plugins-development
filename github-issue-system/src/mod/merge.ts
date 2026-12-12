import type { Claim, Issue } from "./github/issues.js";
import { at, str } from "./github/json.js";
import type { PrStatus } from "./github/pr.js";
import type { Io, Memory } from "./io.js";
import { LIMITS } from "./limits.js";
import { ticketPhase } from "./phase.js";
import { shortId } from "./session/agents.js";
import { cut, printable } from "./text.js";
import { capMap, capSet } from "./tracked.js";

const call = { timeoutMs: LIMITS.CALL_TIMEOUT_MS };

const stderrOf = (stderr: string) => cut(printable(stderr.trim(), false), 200);

function stateOf(stdout: string) {
  try {
    const v: unknown = JSON.parse(stdout);

    return str(at(v, "state"));
  } catch {
    return "";
  }
}

/**
 * Removes a background session: `claude stop` then `claude rm` (which removes its worktree). A session a known
 * session list does not show is marked removed without a call; a failed `claude rm` counts one try.
 *
 * @param io - The io.
 * @param mem - The memory.
 * @param sessionId - The session id.
 */
export async function cleanupSession(io: Io, mem: Memory, sessionId: string) {
  if (mem.sessions !== null && !mem.sessions.has(sessionId)) {
    capSet(mem.removed, sessionId);

    mem.cleanupTries.delete(sessionId);

    return;
  }

  const stop = await io.run(["claude", "stop", shortId(sessionId)], call);

  if (stop.code !== 0) {
    io.log(`claude stop ${sessionId} failed: ${stderrOf(stop.stderr)}`);
  }

  const rm = await io.run(["claude", "rm", shortId(sessionId)], call);

  if (rm.code === 0) {
    capSet(mem.removed, sessionId);

    mem.cleanupTries.delete(sessionId);

    return;
  }

  io.log(`claude rm ${sessionId} failed: ${stderrOf(rm.stderr)}`);

  capMap(mem.cleanupTries, sessionId, (mem.cleanupTries.get(sessionId) ?? 0) + 1);
}

/**
 * Tick step 0: runs `cleanupSession` again for every pending id below `MAX_CLEANUP_TRIES` (reads no GitHub data).
 *
 * @param io - The io.
 * @param mem - The memory.
 */
export async function retryCleanups(io: Io, mem: Memory) {
  // WARNING: iterate a copy: `cleanupSession` re-inserts a failed id at the end of the live map.
  for (const [id, tries] of Array.from(mem.cleanupTries)) {
    if (!mem.removed.has(id) && tries < LIMITS.MAX_CLEANUP_TRIES) {
      await cleanupSession(io, mem, id);
    }
  }
}

/**
 * Closes an issue that is still open after its PR merged, with a comment naming the PR.
 *
 * @param io - The io.
 * @param issue - The issue number.
 * @param prUrl - The merged PR's URL.
 * @returns Whether the issue is closed now.
 */
export async function closeIssue(io: Io, issue: number, prUrl: string) {
  const n = String(issue);

  const view = await io.run(["gh", "issue", "view", n, "--json", "state"], call);

  const state = view.code === 0 ? stateOf(view.stdout) : "";

  if (state === "") {
    io.log(`reading the state of #${n} failed: ${stderrOf(view.stderr)}`);

    return false;
  }

  if (state !== "OPEN") {
    return true;
  }

  const closed = await io.run(["gh", "issue", "close", n, "--comment", `Resolved by ${prUrl}`], call);

  if (closed.code !== 0) {
    io.log(`closing #${n} failed: ${stderrOf(closed.stderr)}`);

    return false;
  }

  return true;
}

/**
 * Merges a ready PR of the viewer on the claimed branch (`--merge --match-head-commit`), then records the ticket,
 * removes its session in the same tick and closes the issue.
 *
 * @param io - The io.
 * @param mem - The memory.
 * @param t - The issue, its claim and its PR.
 * @returns The ticket state.
 */
export async function mergeTicket(io: Io, mem: Memory, t: { issue: Issue; claim: Claim; pr: PrStatus }) {
  const { issue, claim, pr } = t;
  const refusal = !pr.ready ? "the PR is not ready" : pr.headRefName !== claim.branch ? `PR branch ${pr.headRefName} is not ${claim.branch}` : pr.author !== mem.viewer ? `PR author ${pr.author} is not ${mem.viewer}` : undefined;

  if (refusal !== undefined) {
    return ticketPhase("attention", `merge refused: ${refusal}`);
  }

  const merged = await io.run(["gh", "pr", "merge", String(pr.number), "--merge", "--match-head-commit", pr.headOid], call);

  if (merged.code !== 0) {
    return ticketPhase("attention", `merge failed: ${stderrOf(merged.stderr)}`);
  }

  const after = await io.run(["gh", "pr", "view", String(pr.number), "--json", "state", "--jq", ".state"], call);

  if (after.code !== 0 || after.stdout.trim() !== "MERGED") {
    return ticketPhase("waiting", "merge requested, not merged yet (merge queue?)");
  }

  capMap(mem.merged, claim.sessionId, { issue: issue.number, title: issue.title, url: issue.url, prNumber: pr.number, prUrl: pr.url });

  await cleanupSession(io, mem, claim.sessionId);

  await closeIssue(io, issue.number, pr.url);

  return ticketPhase("merged");
}
