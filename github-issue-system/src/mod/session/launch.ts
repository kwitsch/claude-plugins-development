import { ghJson, postComment } from "../github/gh.js";
import type { Issue } from "../github/issues.js";
import { at, str } from "../github/json.js";
import { claimBody, parseClaim } from "../github/markers.js";
import type { Io, Memory } from "../io.js";
import { LIMITS } from "../limits.js";
import { ticketPhase } from "../phase.js";
import { cut, printable } from "../text.js";
import { capMap } from "../tracked.js";
import { parseSessionId } from "./agents.js";
import { branchName, dispatchArgv, sessionName, sessionPrompt } from "./dispatch.js";

const call = { timeoutMs: LIMITS.CALL_TIMEOUT_MS };

function refuse(io: Io, mem: Memory, issue: Issue, reason: string) {
  io.log(`issue #${String(issue.number)}: ${reason}`);

  capMap(mem.failedDispatch, issue.number, reason);

  return { state: ticketPhase("attention", reason), claimed: false };
}

/**
 * Tick step 5 for one issue: re-reads its comments to rule out a claim, starts `claude --worktree <name> ... --bg`,
 * then posts the claim; a failed claim post stops and removes the new session. A failed dispatch is never retried in
 * this main session (`mem.failedDispatch`).
 *
 * @param io - The io.
 * @param mem - The memory.
 * @param issue - The eligible, unclaimed issue.
 * @returns The ticket state and whether the issue is claimed now.
 */
export async function dispatchIssue(io: Io, mem: Memory, issue: Issue) {
  const view = await ghJson(io, ["gh", "issue", "view", String(issue.number), "--json", "comments"]);

  const comments: unknown = at(view, "comments");
  const taken = Array.isArray(comments) && comments.some((c: unknown) => str(at(c, "author", "login")) === mem.viewer && parseClaim(str(at(c, "body"))) !== undefined);

  if (taken) {
    return { state: ticketPhase("building", "claimed by an earlier run"), claimed: true };
  }

  const name = sessionName(issue.number, await io.now());

  if (name === undefined) {
    return refuse(io, mem, issue, "unsafe session name");
  }

  const branch = branchName(issue);

  const started = await io.run(dispatchArgv(name, sessionPrompt(issue, branch)), { timeoutMs: LIMITS.DISPATCH_TIMEOUT_MS });

  const id = started.code === 0 ? parseSessionId(started.stdout) : undefined;

  if (id === undefined) {
    return refuse(io, mem, issue, `dispatch failed: ${started.code === 0 ? "no session id in the output" : cut(printable(started.stderr.trim(), false), 200)}`);
  }

  if (!(await postComment(io, issue.number, claimBody(id, name, branch)))) {
    await io.run(["claude", "stop", id], call);

    await io.run(["claude", "rm", id], call);

    return refuse(io, mem, issue, "claim comment failed");
  }

  return { state: ticketPhase("building"), claimed: true };
}
