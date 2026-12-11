import { ownerOf } from "./records.js";

/** agent_id the server substitutes for a FileChanged payload while a subagent is active: its owner is the session's subagent pool. */
export const POOL_AGENT = "\0pool";

/**
 * The journal owner of a session's subagent pool: where FileChanged records are journaled while a subagent of the session is active.
 *
 * @param session_id - The Claude Code session id.
 * @returns 16 hex characters, the last segment of the pool's record names.
 */
export const poolOwnerOf = (session_id: unknown) => ownerOf({ cwd: "", session_id, agent_id: POOL_AGENT });
