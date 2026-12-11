import type { EngineInterface, Register } from "claude-code";
import { afterBash, afterSessionCwd } from "./probe.js";
import type { NoticeIo, NoticeState } from "./types.js";

function debug($: EngineInterface, text: string) {
  try {
    $.ui.log(text, { to: "debug" });
  } catch {
    return false;
  }

  return true;
}

function ioOf($: EngineInterface) {
  const io = {
    now: () => $.clock.now(),
    cwd: () => $.session.cwd(),
    home: () => $.env.get("HOME"),
    pathVar: () => $.env.get("PATH"),
    install: () => $.env.get("DPRINT_INSTALL"),
    exists: (path) => $.fs.exists(path),
    run: (argv, init) => $.process.run(argv, init),
    toast: (text, init) => {
      $.ui.toast(text, init);
    },
    debug: (text) => {
      debug($, text);
    },
  } satisfies NoticeIo;

  return io;
}

/**
 * Module entry point called by the engine.
 *
 * @param on - Registers a hook for an event.
 */
export const register: Register = (on) => {
  const st: NoticeState = { shownAt: undefined, probe: null, dprintRuns: false, lastDir: undefined };

  on("session.start", async function onSessionStart($, e, next) {
    return afterSessionCwd(ioOf($), st, e, next);
  });

  on("tool.call", { tool: "Bash" }, async function onBash($, e, next) {
    return afterBash(ioOf($), st, e, next);
  });

  on("tool.call", { tool: "EnterWorktree" }, async function onEnterWorktree($, e, next) {
    return afterSessionCwd(ioOf($), st, e, next);
  });

  on("tool.call", { tool: "ExitWorktree" }, async function onExitWorktree($, e, next) {
    return afterSessionCwd(ioOf($), st, e, next);
  });
};
