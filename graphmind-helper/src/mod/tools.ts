import { binaryDirs } from "@shared/graphmind-paths.js";
import type { McpToolName } from "claude-code";

/** The scripts `graphmind setup` installs; their names in `~/.claude/settings.json` mean the user already wired the hooks. */
export const SETUP_SCRIPTS = ["graphmind-session.sh", "graphmind-prompt.sh", "graphmind-search.sh"];

function isMcpToolName(name: string): name is McpToolName {
  return /^mcp__.+__.+$/.test(name);
}

/** The graphmind MCP tools the module uses. */
export type GmTools = {
  /** `gm_status`. */
  status: McpToolName;
  /** `gm_map`. */
  map: McpToolName;
  /** `gm_memory_list`. */
  memoryList: McpToolName;
  /** `gm_search`. */
  search: McpToolName;
};

/**
 * Finds the graphmind MCP tools in the engine's tool list. The plugin's own server and the one `graphmind setup`
 * registers carry different names (`mcp__plugin_graphmind-helper_graphmind__gm_status` and `mcp__graphmind__gm_status`),
 * so the tools are matched by their `__gm_*` suffix on a server whose name holds `graphmind`; the plugin's own server wins.
 *
 * @param tools - The engine's tool list.
 * @returns The tool names, `undefined` when `gm_status` or another needed tool is missing.
 */
export function resolveTools(tools: ReadonlyArray<{ name: string }>) {
  const find = (suffix: string) => {
    const hits = tools.flatMap((t) => /^mcp__.*graphmind.*__gm_/.test(t.name) && t.name.endsWith(`__gm_${suffix}`) && isMcpToolName(t.name) ? [t.name] : []);

    return hits.find((n) => n.includes("plugin_graphmind-helper")) ?? hits[0];
  };

  const status = find("status");
  const map = find("map");
  const memoryList = find("memory_list");
  const search = find("search");

  return status && map && memoryList && search ? { status, map, memoryList, search } : undefined;
}

/**
 * The paths where the graphmind binary may be, in lookup order.
 *
 * @param pathVar - The PATH value, `undefined` when unset.
 * @param home - The home directory, `undefined` when unknown.
 * @returns `<dir>/graphmind` for each directory of `binaryDirs`.
 */
export function binaryPaths(pathVar: string | undefined, home: string | undefined) {
  return binaryDirs(pathVar, home).map((d) => `${d}/graphmind`);
}
