import { realish } from "@shared/scope.js";
import { execFileSync } from "node:child_process";
import process from "node:process";
import type { PostToolUseHookInput } from "../core/hook-types.js";
import { MAX_BUFFER_BYTES, WATCH_LIMIT } from "../core/limits.js";
import { GIT_TIMEOUT_MS } from "../core/timeouts.js";
import { scopedTarget, scratchpadOf } from "../edits/target-scope.js";
import type { ScopeRoots } from "./lint-files.js";

/**
 * Lintable, in-scope files of `cwd` per `git ls-files -co --exclude-standard` (tracked + untracked-not-ignored; in a
 * subdirectory git lists only paths below it, relative to it), each filtered through `scopedTarget` with a per-call
 * directory realpath memo (`roots.dirs`) (drops excluded paths, scratchpad files, dangling links and index entries
 * deleted from disk). The scan stops as soon as more than
 * WATCH_LIMIT files are in scope, so files after that point are never scoped.
 *
 * @param cwd - Payload cwd (`new_cwd` for CwdChanged).
 * @param scratchpad - The session's `scratchpad_dir`, when the payload has one.
 * @returns Lexical absolute paths; [] on git failure or when more than WATCH_LIMIT remain (stderr note).
 */
export function watchList(cwd: string, scratchpad?: string) {
  let out: string;

  try {
    out = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], {
      cwd,
      encoding: "utf8",
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: MAX_BUFFER_BYTES,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return [];
  }

  let roots: ScopeRoots;

  try {
    roots = { cwd: realish(cwd), scratchpad: scratchpad ? realish(scratchpad) : undefined, dirs: new Map() };
  } catch {
    return [];
  }

  const list = new Set<string>();

  for (const rel of out.split("\0")) {
    if (!rel) {
      continue;
    }

    const fp = scopedTarget(cwd, rel, scratchpad, roots)?.fp;

    if (fp) {
      list.add(fp);
    }

    if (list.size > WATCH_LIMIT) {
      process.stderr.write(`universal-lint: watch list: more than ${WATCH_LIMIT} files, FileChanged linting off for this cwd\n`);

      return [];
    }
  }

  return [...list];
}

/**
 * SessionStart/CwdChanged: the watch list as `hookSpecificOutput.watchPaths` (Claude Code then fires FileChanged for
 * those files). Fails open to {}.
 *
 * @param args - The SessionStart/CwdChanged hook payload.
 * @returns The watch-paths output, or {} when the list is empty or for any other event.
 */
export function watchPathsHandler(args: PostToolUseHookInput) {
  try {
    const ev = typeof args?.hook_event_name === "string" ? args.hook_event_name : "";

    if (ev !== "SessionStart" && ev !== "CwdChanged") {
      return {};
    }

    const cwd = typeof args.new_cwd === "string" && args.new_cwd ? args.new_cwd : args.cwd;

    if (typeof cwd !== "string" || !cwd) {
      return {};
    }

    const list = watchList(cwd, scratchpadOf(args));

    return list.length > 0 ? { hookSpecificOutput: { hookEventName: ev, watchPaths: list } } : {};
  } catch {
    return {};
  }
}
