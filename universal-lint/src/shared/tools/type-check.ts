import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { resolveTsconfig } from "../config/config-resolve.js";
import { hashPath } from "../core/digest.js";
import { ANSI_SGR_RE } from "../core/report-text.js";
import { TSC_SPAWN_TIMEOUT_MS } from "../core/timeouts.js";
import { coalesceProjectCheck } from "../handlers/coalesce.js";
import { classifyExit } from "./exit-classify.js";
import { onPath } from "./probe.js";
import { buildSpawnOpts, spawnGroup } from "./spawn.js";

/**
 * Stable cache-file path for tsc's --tsBuildInfoFile, keyed by the resolved
 * tsconfig's realpath so repeat edits within the same project reuse one cache.
 * Lives under ${CLAUDE_PLUGIN_DATA} (persistent, survives plugin updates,
 * exported to hook processes) -- never inside the project tree, so this
 * plugin's "never writes into the repo" property holds even though tsc itself
 * writes a small bookkeeping file. Mirrors memory-enhancement's flagPathFor
 * hash-suffix idiom, but falls back to the OS temp dir, not ".", when the env
 * var is unset (should not happen in a real hook process, but "." resolves
 * against this function's caller's cwd -- the project root -- which would
 * silently violate the very invariant this comment claims).
 *
 * @param tsconfigPath - Path of the resolved tsconfig.json.
 * @returns Absolute path of the tsc buildinfo cache file.
 */
export function tsBuildInfoPathFor(tsconfigPath: string) {
  let resolved: string;

  try {
    resolved = realpathSync(tsconfigPath);
  } catch {
    resolved = path.resolve(tsconfigPath);
  }

  const hash = hashPath(resolved).slice(0, 8);
  const dataDir = process.env.CLAUDE_PLUGIN_DATA || tmpdir();

  return path.resolve(dataDir, `tsc-buildinfo-${hash}.json`);
}

const TSC_SOURCE_DIAGNOSTIC_RE = /\.(?:ts|tsx|mts|cts)[:(]\d+/;

/**
 * Whether tsc's output holds a diagnostic anchored to a real source file (see TSC_SOURCE_DIAGNOSTIC_RE).
 *
 * @param text - Combined tsc output.
 * @returns True when a diagnostic is anchored to a real source file.
 */
export function tscOutputHasSourceDiagnostic(text: string) {
  const plain = text.replaceAll(ANSI_SGR_RE, "");

  return TSC_SOURCE_DIAGNOSTIC_RE.test(plain);
}

export async function runTypeCheck(resolved: string, cwd: string, coalesce = false, session = "") {
  const tsconfigPath = resolveTsconfig(path.dirname(resolved), cwd);

  if (!tsconfigPath) {
    return null;
  }

  const cachePath = tsBuildInfoPathFor(tsconfigPath);

  try {
    mkdirSync(path.dirname(cachePath), { recursive: true });
  } catch {
    return null;
  }

  const localTsc = path.join(cwd, "node_modules", ".bin", "tsc");
  const bin = onPath("tsc") ? "tsc" : existsSync(localTsc) ? localTsc : null;

  if (!bin) {
    return null;
  }

  const spawnTsc = () => spawnGroup(bin, ["--noEmit", "--incremental", "--tsBuildInfoFile", cachePath, "-p", tsconfigPath], buildSpawnOpts(cwd, TSC_SPAWN_TIMEOUT_MS));

  const result = coalesce ? await coalesceProjectCheck(hashPath(`tsc:${tsconfigPath}`), resolved, TSC_SPAWN_TIMEOUT_MS, spawnTsc, session) : await spawnTsc();

  if (!result || result.error || result.signal) {
    return null;
  }

  if (classifyExit("tsc", result.status) !== "issues") {
    return null;
  }

  const text = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;

  if (result.status === 1 && !tscOutputHasSourceDiagnostic(text)) {
    return null;
  }

  return {
    tool: "tsc",
    target: path.relative(cwd, path.dirname(tsconfigPath)) || ".",
    text,
    base: cwd,
  };
}
