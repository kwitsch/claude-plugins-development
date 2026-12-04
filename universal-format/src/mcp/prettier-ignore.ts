import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { prettier } from "./vendor/index.js";

type IgnoreState = {
  hasRules: boolean;
  verdicts: Map<string, boolean>;
};

const ignoreCache = new Map<string, IgnoreState>();

const PRETTIER_IGNORE_FILENAME = ".prettierignore";

function readIgnoreState(cwd: string) {
  const verdicts = new Map<string, boolean>();
  const file = path.join(cwd, PRETTIER_IGNORE_FILENAME);

  if (!existsSync(file)) {
    return { hasRules: false, verdicts };
  }

  let text: string;

  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { hasRules: true, verdicts };
  }

  return { hasRules: text.split(/\r?\n/).some((line) => line !== "" && !line.startsWith("#")), verdicts };
}

/**
 * Whether the base's `.prettierignore` excludes a path. prettier alone decides what matches; a base without rules and
 * an already decided path are answered from the cache. Any error means not ignored.
 *
 * @param filePath - The absolute file path.
 * @param cwd - The base directory.
 * @returns True when the path is ignored.
 */
export async function isPrettierIgnored(filePath: string, cwd: string) {
  try {
    let state = ignoreCache.get(cwd);

    if (state === undefined) {
      state = readIgnoreState(cwd);

      ignoreCache.set(cwd, state);
    }

    if (!state.hasRules) {
      return false;
    }

    const memo = state.verdicts.get(filePath);

    if (memo !== undefined) {
      return memo;
    }

    const info = await prettier.getFileInfo(filePath, { ignorePath: [path.join(cwd, PRETTIER_IGNORE_FILENAME)] });

    state.verdicts.set(filePath, info.ignored);

    return info.ignored;
  } catch {
    return false;
  }
}

/**
 * Re-reads a base's `.prettierignore` and drops its verdicts. Called once a `.prettierignore` write has landed.
 *
 * @param cwd - The base directory.
 */
export function primePrettierIgnoreCache(cwd: string) {
  try {
    ignoreCache.set(cwd, readIgnoreState(cwd));
  } catch {
    ignoreCache.delete(cwd);
  }
}
