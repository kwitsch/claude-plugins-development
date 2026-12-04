#!/usr/bin/env node
import process from "node:process";
import { json } from "node:stream/consumers";
import { watchPathsHandler } from "./lint-core.js";
import type { PostToolUseHookInput } from "./lint-core.js";

try {
  const r = watchPathsHandler((await json(process.stdin)) as PostToolUseHookInput);

  if (r.hookSpecificOutput) {
    process.stdout.write(JSON.stringify(r));
  }
} catch {
}
