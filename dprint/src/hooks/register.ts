import type { Register } from "claude-code";
import { afterBash, afterSessionCwd } from "./probe.js";
import type { NoticeState } from "./types.js";

/**
 * Module entry point called by the engine.
 *
 * @param on - Registers a hook for an event.
 */
export const register: Register = (on) => {
  const st: NoticeState = { shownAt: undefined, probe: null, dprintRuns: false, lastDir: undefined };

  on("session.start", async function onSessionStart($, e, next) {
    return afterSessionCwd($, st, e, next);
  });

  on("tool.call", { tool: "Bash" }, async function onBash($, e, next) {
    return afterBash($, st, e, next);
  });

  on("tool.call", { tool: "EnterWorktree" }, async function onEnterWorktree($, e, next) {
    return afterSessionCwd($, st, e, next);
  });

  on("tool.call", { tool: "ExitWorktree" }, async function onExitWorktree($, e, next) {
    return afterSessionCwd($, st, e, next);
  });
};
