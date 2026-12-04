#!/usr/bin/env node
import { ShipError } from "./errors.js";
import { ensureMergeable } from "./mergeable.js";

const ARGV = process.argv.slice(2);

const [PLATFORM = "", BRANCH = "", BASE = "", PR_ID = ""] = ARGV;

if (ARGV.length !== 4 || !PLATFORM || !BRANCH || !BASE || !PR_ID) {
  process.stderr.write("usage: ship-ensure-mergeable.mjs <github|gitlab> <branch> <base> <pr-id>\n");

  process.exitCode = 64;
} else if (PLATFORM !== "github" && PLATFORM !== "gitlab") {
  process.stderr.write(`unknown platform: ${PLATFORM} (expected github or gitlab)\n`);

  process.exitCode = 64;
} else {
  try {
    process.stdout.write(`mergeState=${ensureMergeable(PLATFORM, BRANCH, BASE, PR_ID)}\n`);
  } catch (error) {
    if (!(error instanceof ShipError)) {
      throw error;
    }

    process.stderr.write(`ship-ensure-mergeable: ${error.message}\n`);

    process.exitCode = 1;
  }
}
