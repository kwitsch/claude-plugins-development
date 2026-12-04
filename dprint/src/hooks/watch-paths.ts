#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { inScope, scopeOf } from "../mcp/format.js";
import { dprintFilePaths, watchDirectories } from "../mcp/watch-list.js";

async function watchList(cwd: string, scratchpadDir: string | undefined): Promise<Array<string>> {
  const lines = await dprintFilePaths(cwd);

  const sc = scopeOf({ cwd, scratchpad_dir: scratchpadDir });

  if (sc === null) {
    return [];
  }

  return lines.filter((p) => inScope(sc, p) !== null);
}

async function main(): Promise<void> {
  try {
    const input = JSON.parse(readFileSync(0, "utf8")) as {
      hook_event_name?: string;
      cwd?: string;
      new_cwd?: string;
      scratchpad_dir?: string;
    };

    const ev = input.hook_event_name;

    if (ev !== "SessionStart" && ev !== "CwdChanged") {
      return;
    }

    const files = await watchList(
      input.new_cwd || input.cwd || "",
      input.scratchpad_dir,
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
