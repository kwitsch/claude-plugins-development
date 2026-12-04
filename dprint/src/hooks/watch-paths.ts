#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { inScope, scopeOf } from "../mcp/format.js";
import { dprintFilePaths, watchDirectories } from "../mcp/watch-list.js";

async function watchList(cwd: string, scratchpadDir: string | undefined) {
  const lines = await dprintFilePaths(cwd);

  const sc = scopeOf({ cwd, scratchpad_dir: scratchpadDir });

  if (sc === null) {
    return [];
  }

  return lines.filter((p) => inScope(sc, p) !== null);
}

type HookInput = { hook_event_name?: unknown; cwd?: unknown; new_cwd?: unknown; scratchpad_dir?: unknown };

async function main() {
  try {
    const parsed: unknown = JSON.parse(readFileSync(0, "utf8"));
    const input: HookInput = typeof parsed === "object" && parsed !== null ? parsed : {};
    const str = (value: unknown) => (typeof value === "string" ? value : undefined);
    const ev = str(input.hook_event_name);

    if (ev !== "SessionStart" && ev !== "CwdChanged") {
      return;
    }

    const files = await watchList(
      str(input.new_cwd) || str(input.cwd) || "",
      str(input.scratchpad_dir),
    );

    const watchPaths = process.env.DPRINT_WATCH_DIRECTORIES === "1" ? watchDirectories(files) : files;

    if (watchPaths.length) {
      process.stdout.write(
        JSON.stringify({ hookSpecificOutput: { hookEventName: ev, watchPaths } }),
      );
    }
  } catch (error) {
    process.stderr.write(
      `[dprint-hooks] watch-paths failed open: ${error instanceof Error ? error.message : String(error)}\n`,
    );
  }
}

await main();
