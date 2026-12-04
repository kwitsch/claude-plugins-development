import type { HookInput } from "./hook-input-types.js";
import { slowRoots, watchCache } from "./caches.js";

export const cwdOverrides = new Map<string, string>();

export const overrideKey = (args: {
  agent_id?: string;
  session_id?: string;
}) => args.agent_id || args.session_id || "";

function setCwd(
  args: { agent_id?: string; session_id?: string },
  cwd: string | undefined,
) {
  const key = overrideKey(args);

  if (key) {
    if (cwd) {
      cwdOverrides.set(key, cwd);
    } else {
      cwdOverrides.delete(key);
    }
  }

  if (cwd) {
    watchCache.delete(cwd);

    slowRoots.delete(cwd);
  }

  return {};
}

/**
 * CwdChanged hook: use `new_cwd` for this session's or subagent's later `format_pre` calls.
 *
 * @param args - Hook input with `new_cwd`, `session_id` and `agent_id`.
 * @returns `{}`.
 */
export const cwdChanged = (args: HookInput<"cwd_changed"> = {}) => setCwd(args, args.new_cwd);

/**
 * PostToolUse EnterWorktree hook: CwdChanged does not fire for it, so take the worktree path from the tool
 * response.
 *
 * @param args - Hook input with `tool_response.worktreePath`, `session_id` and `agent_id`.
 * @returns `{}`.
 */
export const worktreeEntered = (args: HookInput<"worktree_entered"> = {}) => setCwd(args, args.tool_response?.worktreePath);

/**
 * PostToolUse ExitWorktree hook: switch to the cwd the session is restored to (`restoredCwd`; the cwd from
 * before EnterWorktree, or Claude Code's fallback when that no longer exists), else the stale worktree root
 * would skip every file outside it.
 *
 * @param args - Hook input with `tool_response.restoredCwd`, `session_id` and `agent_id`.
 * @returns `{}`.
 */
export const worktreeExited = (args: HookInput<"worktree_exited"> = {}) => setCwd(args, args.tool_response?.restoredCwd);
