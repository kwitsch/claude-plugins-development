import { capSet } from "../core/limits.js";
import { ownerOf } from "./records.js";

/** agent_id the server substitutes for a FileChanged payload while a subagent is active: its owner is the session's subagent pool. */
export const POOL_AGENT = "\0pool";

/** An active subagent that has neither started nor edited for this long counts as gone (a missed SubagentStop must not hold the pool for ever). */
export const SUBAGENT_STALE_MS = 3_600_000;

const active = new Map<string, number>();

const keyOf = (session_id: string, agent_id: string) => `${session_id}\0${agent_id}`;

/**
 * The journal owner of a session's subagent pool: where FileChanged records are journaled while a subagent of the session is active.
 *
 * @param session_id - The Claude Code session id.
 * @returns 16 hex characters, the last segment of the pool's record names.
 */
export const poolOwnerOf = (session_id: unknown) => ownerOf({ cwd: "", session_id, agent_id: POOL_AGENT });

/**
 * Records that a subagent is active (SubagentStart); a known agent gets a new time.
 *
 * @param session_id - The session id.
 * @param agent_id - The subagent's id.
 */
export function markActive(session_id: string, agent_id: string) {
  capSet(active, keyOf(session_id, agent_id), Date.now());
}

/**
 * Renews a known active subagent's time (its own Write/Edit). Never creates an entry: a subagent whose SubagentStart
 * was skipped keeps the behaviour it had before the pool, instead of becoming an entry nobody may end.
 *
 * @param session_id - The session id.
 * @param agent_id - The subagent's id.
 */
export function refreshActive(session_id: string, agent_id: string) {
  const key = keyOf(session_id, agent_id);

  if (active.has(key)) {
    capSet(active, key, Date.now());
  }
}

/**
 * Ends a subagent (every non-blocking exit of its SubagentStop). An unknown id is a no-op.
 *
 * @param session_id - The session id.
 * @param agent_id - The subagent's id.
 */
export function endSubagent(session_id: string, agent_id: string) {
  active.delete(keyOf(session_id, agent_id));
}

/**
 * The active subagents of a session; entries older than `SUBAGENT_STALE_MS` are dropped first (every session's).
 *
 * @param session_id - The session id (anything that is not a string has no agents).
 * @returns The agent ids.
 */
export function activeAgents(session_id: unknown) {
  if (typeof session_id !== "string") {
    return [];
  }

  const now = Date.now();
  const prefix = `${session_id}\0`;
  const ids: Array<string> = [];

  for (const [key, at] of active) {
    if (now - at > SUBAGENT_STALE_MS) {
      active.delete(key);

      continue;
    }

    if (key.startsWith(prefix)) {
      ids.push(key.slice(prefix.length));
    }
  }

  return ids;
}
