import { accessSync, constants as fsConstants, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import type { LintTool } from "../core/lang-registry.js";

const PROBE_MISS_TTL_MS = 10 * 60 * 1000;

type ProbeStore = { hits: Record<string, string>; misses: Record<string, number> };

export const probeCache = new Map<string, boolean>();

let probeStore: ProbeStore | null = null;

function isExecutableFile(p: string) {
  try {
    accessSync(p, fsConstants.X_OK);
  } catch {
    return false;
  }

  return isFile(p);
}

export function isFile(p: string) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * Whether a tool is executable on PATH (memoized per tool call in `probeCache`, across calls in `probeStore`).
 *
 * @param tool - Binary name to look for.
 * @returns True when an executable of that name sits in a PATH directory.
 * @remarks A stored hit is re-validated with `isExecutableFile` on its directory; a stored miss is trusted while
 * `0 <= Date.now() - at < PROBE_MISS_TTL_MS` (a future-dated miss is expired); otherwise PATH is scanned and the
 * result stored. Nothing is persisted: the store lives in the process, so a planted or stale file cannot answer.
 * Residuals: (1) a newly installed tool is not seen for up to 10 min after a miss, also an earlier chain tool (a
 * later chain tool, a local bin or npx runs meanwhile); (2) a copy added to an earlier PATH dir is not noticed
 * (presence only: the spawn is by bare name, so PATH's first binary runs); (3) a tool reachable only through a
 * relative PATH entry is cwd-dependent: never stored as a hit, and its miss is per process, not per cwd.
 * Exported for the tests (the miss TTL).
 */
export function onPath(tool: string) {
  const cached = probeCache.get(tool);

  if (cached !== undefined) {
    return cached;
  }

  probeStore ??= { hits: {}, misses: {} };

  const known = probeStore.hits[tool];

  if (typeof known === "string" && path.isAbsolute(known)) {
    if (isExecutableFile(path.join(known, tool))) {
      probeCache.set(tool, true);

      return true;
    }
  }

  const at = probeStore.misses[tool];

  if (typeof at === "number") {
    const age = Date.now() - at;

    if (age >= 0 && age < PROBE_MISS_TTL_MS) {
      probeCache.set(tool, false);

      return false;
    }
  }

  let foundDir: string | null = null;

  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) {
      continue;
    }

    if (isExecutableFile(path.join(dir, tool))) {
      foundDir = dir;

      break;
    }
  }

  if (foundDir === null || path.isAbsolute(foundDir)) {
    Reflect.deleteProperty(probeStore.hits, tool);

    Reflect.deleteProperty(probeStore.misses, tool);

    if (foundDir === null) {
      probeStore.misses[tool] = Date.now();
    } else {
      probeStore.hits[tool] = foundDir;
    }
  }

  const found = foundDir !== null;

  probeCache.set(tool, found);

  return found;
}

/**
 * A tool is available directly on PATH, or indirectly via `npx <npmSpec>` when
 * the registry declares npmSpec (a verified-official npm package only -- see
 * the REGISTRY comments) and npx itself is on PATH. Booleans are passed in
 * rather than calling onPath() internally so this stays a pure, unit-testable
 * function.
 *
 * @remarks
 * Models only the PATH-or-npx availability. It ignores the project-local
 * `node_modules/.bin` route, so it is not the production selection:
 * `selectLintTool` (PATH > local bin > npx) is.
 *
 * @param tool - Chain entry to check.
 * @param toolOnPath - Whether the tool binary is on PATH.
 * @param npxOnPath - Whether npx is on PATH.
 * @returns True when the tool can run directly or via npx.
 */
export function isToolAvailable(tool: LintTool, toolOnPath: boolean, npxOnPath: boolean) {
  return toolOnPath || (!!tool.npmSpec && npxOnPath);
}
