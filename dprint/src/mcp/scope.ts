import { isExcludedPath, outside, realish } from "@shared/scope.js";
import path from "node:path";
import { cwdOverrides, overrideKey } from "./cwd-state.js";

/** Effective working directory of one hook call, resolved once for many {@link inScope} checks. */
export type Scope = {
  /** Lexical effective cwd: the `dprint lsp` root and the `findConfig` start. */
  root: string;
  /** Real path of `root`. */
  realRoot: string;
  /** Lexical `path.resolve` of the session's `scratchpad_dir` (the fast-pass form of `realScratch`), or `null` when the payload has none. */
  scratch: string | null;
  /** Real path of the session's `scratchpad_dir`, or `null` when the payload has none. */
  realScratch: string | null;
};

/**
 * Resolve the effective cwd of a hook payload.
 *
 * @remarks
 * The cwd override of the session/subagent ({@link cwdOverrides}), else the payload's `cwd`; never the MCP
 * server's own `process.cwd()`.
 *
 * @param args - Hook input: `cwd`, `agent_id`, `session_id`, `scratchpad_dir`.
 * @returns The scope, or `null` when no cwd is known or a path cannot be resolved (callers skip).
 */
export function scopeOf(
  args: {
    cwd?: string;
    agent_id?: string;
    session_id?: string;
    scratchpad_dir?: string;
  } = {},
) {
  const key = overrideKey(args);
  const root = (key && cwdOverrides.get(key)) || args.cwd || "";

  if (!root) {
    return null;
  }

  try {
    return {
      root,
      realRoot: realish(root),
      scratch: args.scratchpad_dir && path.isAbsolute(args.scratchpad_dir) ? path.resolve(args.scratchpad_dir) : null,
      realScratch: args.scratchpad_dir ? realish(args.scratchpad_dir) : null,
    };
  } catch {
    return null;
  }
}

/**
 * Decide whether a file belongs to the scope and may be formatted.
 *
 * @param sc - Scope from {@link scopeOf}.
 * @param file - File path, absolute or relative to `sc.root`.
 * @returns `fp` (the path as Claude used it, resolved against `sc.root`) and `real` (its real path) when the
 * real path is strictly inside `sc.realRoot`, not an {@link isExcludedPath} path and not inside the scratchpad
 * (a lexical prefix test first, so a scratchpad hit makes no fs call; then the real path); else `null` (also for
 * an empty path, the cwd itself, or a dangling/unresolvable link).
 */
export function inScope(
  sc: Scope,
  file: string,
) {
  if (!file) {
    return null;
  }

  const fp = path.resolve(sc.root, file);

  if (sc.scratch !== null && !outside(path.relative(sc.scratch, fp))) {
    return null;
  }

  let real: string;

  try {
    real = realish(fp);
  } catch {
    return null;
  }

  const rel = path.relative(sc.realRoot, real);

  if (rel === "" || outside(rel) || isExcludedPath(rel)) {
    return null;
  }

  if (sc.realScratch !== null) {
    const sp = path.relative(sc.realScratch, real);

    if (sp === "" || !outside(sp)) {
      return null;
    }
  }

  return { fp, real };
}
