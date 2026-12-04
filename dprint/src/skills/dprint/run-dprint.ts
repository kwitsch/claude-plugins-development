#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { findConfig } from "./find-config.js";
import { dprintArgv, findDprint } from "./find-dprint.js";

async function run(args: Array<string>): Promise<number> {
  const sub = args[0];

  if (
    args.length < 1
    || args.length > 2
    || (sub !== "check" && sub !== "fmt")
    || (args.length === 2 && args[1] === "")
  ) {
    process.stderr.write("usage: node run-dprint.mjs <check|fmt> [scope]\n");

    return 2;
  }

  const cmd = await findDprint();

  if (cmd === null || findConfig(process.cwd()) === null) {
    const missing = cmd === null;

    process.stdout.write(`status=notsetup reason=${missing ? "missing" : "noconfig"}\n`);

    process.stderr.write(
      `dprint is not set up here (${missing ? "no dprint found" : "no dprint config found in this directory or its ancestors up to the git root"}): run /dprint init (/dprint:dprint init) first\n`,
    );

    return 3;
  }

  const r = spawnSync(...dprintArgv(cmd, args.length === 2 ? [sub, "--", args[1]] : [sub]), { stdio: "inherit" });

  if (r.error || r.status === null) {
    process.stderr.write(`run-dprint: '${cmd.join(" ")} ${sub}' failed: ${r.error?.message ?? String(r.signal)}\n`);

    return 2;
  }

  return r.status;
}

process.exitCode = await run(process.argv.slice(2));
