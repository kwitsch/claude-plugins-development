import path from "node:path";
import { localBin } from "../config/config-lookup.js";
import { resolveCargoManifest } from "../config/config-resolve.js";
import type { LangEntry, LintTool } from "../core/lang-registry.js";
import { CARGO_SPAWN_TIMEOUT_MS, SPAWN_TIMEOUT_MS } from "../core/timeouts.js";
import { buildArgv } from "./lint-args.js";
import { onPath } from "./probe.js";

function selectLintTool(chain: Array<LintTool>, fileDir: string, cwd: string) {
  for (const tool of chain) {
    if (onPath(tool.name)) {
      return { tool, local: null };
    }
  }

  for (const tool of chain) {
    const local = tool.npmSpec ? localBin(tool.name, fileDir, cwd) : null;

    if (local) {
      return { tool, local };
    }
  }

  if (!onPath("npx")) {
    return null;
  }

  for (const tool of chain) {
    if (tool.npmSpec) {
      return { tool, local: null };
    }
  }

  return null;
}

export interface ChainPlan {
  tool: LintTool;
  local: string | null;
  argv: Array<string>;
  spawnCwd: string;
  timeout: number;
  manifest: string | null;
}

export function isFileScoped(tool: ChainPlan["tool"]) {
  return !tool.targetsDir && !tool.manifestPath;
}

export function chainTarget(tool: ChainPlan["tool"], manifest: string | null | undefined, cwd: string, fp: string) {
  return tool.targetsDir ? path.relative(cwd, path.dirname(fp)) || "." : manifest ? path.relative(cwd, path.dirname(manifest)) || "." : path.relative(cwd, fp);
}

export function planChainLint(lang: LangEntry, resolved: string, cwd: string) {
  const sel = selectLintTool(lang.chain, path.dirname(resolved), cwd);

  if (!sel) {
    return null;
  }

  const { tool } = sel;
  let manifest: string | null = null;

  if (tool.manifestPath) {
    manifest = resolveCargoManifest(path.dirname(resolved), cwd);

    if (!manifest) {
      return null;
    }
  }

  const spawnCwd = sel.local ? path.join(sel.local, "../../..") : cwd;
  const argv = buildArgv(tool, resolved, cwd, manifest, spawnCwd);
  const timeout = tool.manifestPath ? CARGO_SPAWN_TIMEOUT_MS : SPAWN_TIMEOUT_MS;

  return { tool, local: sel.local, argv, spawnCwd, timeout, manifest };
}
