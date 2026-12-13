import { ghJson, postComment } from "../github/gh.js";
import type { Issue } from "../github/issues.js";
import { at, str } from "../github/json.js";
import { claimBody, parseClaim } from "../github/markers.js";
import type { Io, Memory } from "../io.js";
import { LIMITS } from "../limits.js";
import { cleanupSession } from "../merge.js";
import { ticketPhase } from "../phase.js";
import { cut, printable } from "../text.js";
import { capMap } from "../tracked.js";
import { parseAgentRows, parseSessionId } from "./agents.js";
import { branchName, dispatchArgv, sessionName, sessionPrompt } from "./dispatch.js";

const call = { timeoutMs: LIMITS.CALL_TIMEOUT_MS };

function refuse(io: Io, mem: Memory, issue: Issue, reason: string) {
  io.log(`issue #${String(issue.number)}: ${reason}`);

  capMap(mem.failedDispatch, issue.number, reason);

  return { state: ticketPhase("attention", reason), claimed: false };
}

function viewerClaims(view: unknown, viewer: string) {
  const comments: unknown = at(view, "comments");

  return (Array.isArray(comments) ? comments : []).flatMap((c: unknown) => {
    const claim = str(at(c, "author", "login")) === viewer ? parseClaim(str(at(c, "body"))) : undefined;

    return claim === undefined ? [] : [claim];
  });
}

async function fullId(io: Io, name: string, id: string) {
  const list = await io.run(["claude", "agents", "--json"], call);

  const row = list.code === 0 ? parseAgentRows(list.stdout).find((r) => r.id === id || r.short === id || r.cwd.endsWith(`/${name}`)) : undefined;

  return row?.id ?? id;
}

async function strayIds(io: Io, name: string, id: string | undefined) {
  if (id !== undefined) {
    return [id];
  }

  const list = await io.run(["claude", "agents", "--json"], call);

  return list.code === 0 ? parseAgentRows(list.stdout).filter((r) => r.name === name || r.cwd.endsWith(`/${name}`)).map((r) => r.id) : [];
}

async function removeStray(io: Io, mem: Memory, name: string, id: string | undefined) {
  const ids = await strayIds(io, name, id);

  for (const found of ids) {
    // WARNING: the session list of this tick predates the new session; cleanupSession would only mark an unknown id removed.
    mem.sessions?.set(found, "idle");

    await cleanupSession(io, mem, found);
  }
}

/**
 * Tick step 5 for one issue: re-reads its comments to rule out a claim, starts `claude --worktree <name> ... --bg`
 * on a branch unique to this dispatch, then posts the claim and re-reads the comments: when another loop's earlier
 * claim is there, this session is removed. A failed dispatch or claim stops and removes the session it started (found
 * by its worktree name when the dispatch printed no id); failed removals are retried by the cleanup. A failed
 * dispatch is never retried in this main session (`mem.failedDispatch`).
 *
 * @param io - The io.
 * @param mem - The memory.
 * @param issue - The eligible, unclaimed issue.
 * @returns The ticket state and whether the issue is claimed now.
 */
export async function dispatchIssue(io: Io, mem: Memory, issue: Issue) {
  const view = await ghJson(io, ["gh", "issue", "view", String(issue.number), "--json", "comments"]);

  if (viewerClaims(view, mem.viewer).length > 0) {
    return { state: ticketPhase("building", "claimed by an earlier run"), claimed: true };
  }

  const epoch = await io.now();

  const name = sessionName(issue.number, epoch);

  if (name === undefined) {
    return refuse(io, mem, issue, "unsafe session name");
  }

  const branch = branchName(issue, name.slice(name.lastIndexOf("-") + 1));

  const started = await io.run(dispatchArgv(name, sessionPrompt(issue, branch)), { timeoutMs: LIMITS.DISPATCH_TIMEOUT_MS });

  const id = started.code === 0 ? parseSessionId(started.stdout) : undefined;

  if (id === undefined) {
    await removeStray(io, mem, name, undefined);

    return refuse(io, mem, issue, `dispatch failed: ${started.code === 0 ? "no session id in the output" : cut(printable(started.stderr.trim(), false), 200)}`);
  }

  const sessionId = await fullId(io, name, id);

  if (!(await postComment(io, issue.number, claimBody(sessionId, name, branch)))) {
    await removeStray(io, mem, name, id);

    return refuse(io, mem, issue, "claim comment failed");
  }

  try {
    const first = viewerClaims(await ghJson(io, ["gh", "issue", "view", String(issue.number), "--json", "comments"]), mem.viewer)[0];

    if (first !== undefined && first.sessionId !== sessionId) {
      await removeStray(io, mem, name, id);

      return { state: ticketPhase("building", "claimed by another loop"), claimed: true };
    }
  } catch (error) {
    io.log(`re-reading the claims of #${String(issue.number)} failed: ${cut(String(error), 200)}`);
  }

  return { state: ticketPhase("building"), claimed: true };
}
