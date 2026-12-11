import { isExcludedPath, outside, realish } from "@shared/scope.js";
import { existsSync, lstatSync } from "node:fs";
import path from "node:path";
import type { PostToolUseHookInput } from "../core/hook-types.js";
import { EXT_MAP, TYPE_CHECK_EXTS } from "../core/lang-registry.js";

export function scratchpadOf(args: PostToolUseHookInput) {
  return typeof args.scratchpad_dir === "string" ? args.scratchpad_dir : undefined;
}

/**
 * The real-path scope rule shared by every event (dprint's `inScope`): `file` resolved against `cwd` must have a
 * lintable extension (checked first, pure string work before any filesystem call), not lie lexically inside
 * `scratchpad` when given (a pure `path.relative` test before any filesystem call; a miss still meets the real-path
 * check), exist, its real path must lie strictly inside realpath(cwd), not be excluded (`isExcludedPath` on the path
 * relative to the real cwd), not lie inside realpath(scratchpad) when given, and not be a dangling link.
 *
 * @param cwd - Payload cwd (the scope root; never `process.cwd()`).
 * @param file - Absolute or cwd-relative path.
 * @param scratchpad - The session's `scratchpad_dir`, when the payload has one.
 * @param roots - Pre-resolved `realish(cwd)` / `realish(scratchpad)`, so a caller scoping many files resolves them once.
 *   `dirs` (only `watchList` passes it, a fresh map per call) memoizes lexical dirname -> `realish(dirname)`: one lstat
 *   per file, a non-symlink leaf's real path is `realish(dirname)/basename`, a symlinked leaf takes the full `realish`,
 *   and a missing leaf is out of scope. Same results as without it.
 * @returns `{ fp, real }` (lexical absolute path, real path) or null when out of scope.
 */
export function scopedTarget(cwd: string, file: string, scratchpad?: string, roots?: { cwd: string; scratchpad?: string; dirs?: Map<string, string> }) {
  try {
    const fp = path.resolve(cwd, file);
    const ext = path.extname(fp).toLowerCase();

    if (!EXT_MAP[ext] && !TYPE_CHECK_EXTS.has(ext)) {
      return null;
    }

    if (scratchpad && path.isAbsolute(scratchpad) && !outside(path.relative(path.resolve(scratchpad), fp))) {
      return null;
    }

    let real: string;

    if (roots?.dirs) {
      const st = lstatSync(fp, { throwIfNoEntry: false });

      if (!st) {
        return null;
      }

      if (st.isSymbolicLink()) {
        real = realish(fp);
      } else {
        const dir = path.dirname(fp);
        let dirReal = roots.dirs.get(dir);

        if (dirReal === undefined) {
          dirReal = realish(dir);

          roots.dirs.set(dir, dirReal);
        }

        real = path.join(dirReal, path.basename(fp));
      }
    } else {
      real = realish(fp);
    }

    const rel = path.relative(roots?.cwd ?? realish(cwd), real);

    if (rel === "" || outside(rel) || isExcludedPath(rel)) {
      return null;
    }

    if (scratchpad) {
      const rs = roots ? roots.scratchpad ?? realish(scratchpad) : realish(scratchpad);

      if (real === rs || real.startsWith(rs + path.sep)) {
        return null;
      }
    }

    if (!roots?.dirs && !existsSync(fp)) {
      return null;
    }

    return { fp, real };
  } catch {
    return null;
  }
}

export function postToolScope(args: PostToolUseHookInput) {
  try {
    if (args?.tool_response?.success === false) {
      return null;
    }

    const cwd = typeof args?.cwd === "string" ? args.cwd : "";
    const fp = args?.tool_input?.file_path;

    if (!cwd || typeof fp !== "string" || !fp) {
      return null;
    }

    return scopedTarget(cwd, fp, scratchpadOf(args));
  } catch {
    return null;
  }
}

/**
 * Run every cheap entry guard and return the resolved absolute lint target, or null when any guard rejects
 * (success===false, missing cwd/file_path, or `scopedTarget` rejects: outside the real cwd, excluded, inside
 * `scratchpad_dir`, dangling link, unsupported extension, file absent). Used by lintFileHandler; the skill driver's lintFilesHandler
 * scopes through `scopedTarget` directly and must be kept in step. Fails closed to null on any unexpected error, matching lintFileHandler's fail-open-to-{} philosophy.
 *
 * @param args - The PostToolUse hook payload.
 * @returns The lexical absolute path to lint, or null when a guard rejects.
 */
export function resolveLintTarget(args: PostToolUseHookInput) {
  return postToolScope(args)?.fp ?? null;
}
