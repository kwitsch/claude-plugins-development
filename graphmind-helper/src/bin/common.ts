import { binaryDirs } from "@shared/graphmind-paths.js";
import { spawnSync } from "node:child_process";
import { accessSync, constants, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";

type McpServers = { graphmind?: unknown };

/**
 * The graphmind binary: the first executable file on PATH, else in the places the setup scripts add to PATH (`binaryDirs`, the same
 * `@shared/graphmind-paths.js` list as the hooks). Like `command -v`, a directory or a non-executable `graphmind` is skipped.
 *
 * @param env - Process environment.
 * @returns Absolute path, `undefined` when there is none.
 */
export function findGraphmind(env: NodeJS.ProcessEnv = process.env) {
  return binaryDirs(env.PATH, homedir(), delimiter).map((d) => join(d, "graphmind")).find(isExecutableFile);
}

function isExecutableFile(p: string) {
  try {
    accessSync(p, constants.X_OK);

    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * Whether the working directory is inside a registered graphmind project (`graphmind which` exits 0).
 *
 * @param bin - The binary.
 * @returns True when registered.
 */
export function registered(bin: string) {
  return spawnSync(bin, ["which"], { timeout: 10_000, stdio: "ignore" }).status === 0;
}

/**
 * The `projects` key of `.claude.json` that Claude Code reads for `cwd`: the git root (for a linked worktree the main checkout's
 * root, or the common git dir of a bare or --separate-git-dir repo), outside git the real `cwd`. Only that one entry is loaded, never those of ancestors.
 *
 * @param cwd - Working directory; omitted, git inherits the process's own (`process.cwd()` mangles a non-UTF-8 folder name, and spawning there fails).
 * @returns Absolute real path.
 */
export function claudeProjectKey(cwd?: string) {
  const rp = (opt: string) => {
    const r = spawnSync("git", ["rev-parse", "--path-format=absolute", opt], { cwd, encoding: "utf8", timeout: 10_000 });

    return r.status === 0 ? r.stdout.slice(0, -1) : undefined;
  };

  const top = rp("--show-toplevel");
  const gitDir = top && rp("--git-dir");
  const common = top && rp("--git-common-dir");
  const key = top ? (common && gitDir !== common ? (basename(common) === ".git" ? dirname(common) : common) : top) : (cwd ?? process.cwd());

  try {
    return realpathSync(key);
  } catch {
    return key;
  }
}

/**
 * Whether `graphmind setup` already registered its MCP server in Claude Code's global config `.claude.json`.
 *
 * @param configDir - Directory of that file: `CLAUDE_CONFIG_DIR`, else the home directory (as Claude Code resolves it).
 * @param cwd - Working directory, default the process's own: only the project entry Claude Code loads for it counts (`claudeProjectKey`).
 * @returns True when a server named `graphmind` exists at the top level or in that project entry and that entry's `disabledMcpServers` does not list it.
 */
export function setupMcpPresent(configDir: string = process.env.CLAUDE_CONFIG_DIR || homedir(), cwd?: string) {
  try {
    const text = readFileSync(join(configDir, ".claude.json"), "utf8");

    if (!text.includes("\"graphmind\"")) {
      return false;
    }

    const parsed: unknown = JSON.parse(text);
    const json: { mcpServers?: McpServers; projects?: Record<string, { mcpServers?: McpServers; disabledMcpServers?: unknown }> } = typeof parsed === "object" && parsed !== null ? parsed : {};
    const p = json.projects?.[claudeProjectKey(cwd)];

    if (Array.isArray(p?.disabledMcpServers) && p.disabledMcpServers.includes("graphmind")) {
      return false;
    }

    return Boolean(json.mcpServers?.graphmind ?? p?.mcpServers?.graphmind);
  } catch {
    return false;
  }
}
