#!/usr/bin/env node
import process from "node:process";
import { json } from "node:stream/consumers";
import { watchPathsHandler } from "../shared/handlers/watch-list.js";

try {
  const input = await json(process.stdin);

  const r = typeof input === "object" && input !== null ? watchPathsHandler({ ...input, cwd: "cwd" in input && typeof input.cwd === "string" ? input.cwd : "" }) : {};

  if ("hookSpecificOutput" in r) {
    process.stdout.write(JSON.stringify(r));
  }
} catch {
}
