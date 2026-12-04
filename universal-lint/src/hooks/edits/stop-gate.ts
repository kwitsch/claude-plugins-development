import type { PostToolUseHookInput } from "../core/hook-types.js";
import { ownerOf } from "./records.js";

export const blocked = new Map<string, number>();

/**
 * Whether a Stop or SubagentStop payload is the continuation of a stop this owner already blocked: the in-memory
 * marker from `markBlocked` lets the active stop through. A stop that is not active clears the marker.
 *
 * @param args - The Stop or SubagentStop hook payload.
 * @returns True when the sweep must be skipped.
 */
export function stopAlreadyBlocked(args: PostToolUseHookInput) {
  const owner = ownerOf(args);

  if (args.stop_hook_active !== true) {
    blocked.delete(owner);

    return false;
  }

  return blocked.has(owner);
}

/**
 * Records in memory that the stop of `owner` was blocked (pruned with the activity times).
 *
 * @param owner - The owner id from `ownerOf`.
 */
export function markBlocked(owner: string) {
  blocked.set(owner, Date.now());
}
