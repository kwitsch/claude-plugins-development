import { accessSync, constants, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";
import process from "node:process";

function isExecutable(file: string) {
  try {
    accessSync(file, constants.X_OK);

    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Finds the Claude Code executable the provider starts: the shipped plugin has no `node_modules`, so the Agent SDK cannot find its own native binary.
 *
 * @param env - The process environment: `CLAUDE_CODE_EXECPATH` (set by Claude Code), then `claude` on `PATH`.
 * @param executable - Whether a path is an executable file (injected by tests).
 * @returns The executable path, or undefined to leave the lookup to the SDK.
 */
export function findClaude(env: Record<string, string | undefined>, executable: (file: string) => boolean = isExecutable) {
  const exec = env["CLAUDE_CODE_EXECPATH"];

  if (exec && executable(resolve(exec))) {
    return resolve(exec);
  }

  const names = process.platform === "win32" ? ["claude.exe", "claude.cmd"] : ["claude"];
  const dirs = (env["PATH"] ?? "").split(delimiter).filter(Boolean);

  for (const name of names) {
    for (const dir of dirs) {
      const file = resolve(dir, name);

      if (executable(file)) {
        return file;
      }
    }
  }

  return undefined;
}
