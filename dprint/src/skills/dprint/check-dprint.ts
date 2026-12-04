#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { dprintArgv, findDprint } from "./find-dprint.js";

const MIN_VERSION = "0.50.0";

interface CheckResult {
  code: number;
  status: string;
  version: string;
  path: string;
}

function compareToMin(version: string) {
  const a = version.split(".").map(Number);
  const b = MIN_VERSION.split(".").map(Number);

  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) {
      return a[i] - b[i];
    }
  }

  return 0;
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
async function check(args: Array<string>): Promise<CheckResult> {
  if (args.length > 0) {
    process.stderr.write("usage: node check-dprint.mjs (takes no arguments)\n");

    return { code: 2, status: "error", version: "-", path: "-" };
  }

  const cmd = await findDprint();

  if (cmd === null) {
    return { code: 10, status: "missing", version: "-", path: "-" };
  }

  const path = cmd.length > 1 ? "npx" : cmd[0];

  let out: string;

  try {
    out = String(
      execFileSync(...dprintArgv(cmd, ["--version"]), {
        encoding: "utf8",
        timeout: 10_000,
        stdio: ["ignore", "pipe", "pipe"],
      }),
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);

    process.stderr.write(`check-dprint: '${cmd.join(" ")} --version' failed: ${msg}\n`);

    return { code: 2, status: "error", version: "-", path };
  }

  const m = /^dprint (\d+)\.(\d+)\.(\d+)(-\S+)?/.exec(out.trim());

  if (!m) {
    process.stderr.write(
      `check-dprint: unparseable '${cmd.join(" ")} --version' output: ${JSON.stringify(out.trim())}\n`,
    );

    return { code: 2, status: "error", version: "-", path };
  }

  const version = `${m[1]}.${m[2]}.${m[3]}`;
  const cmp = compareToMin(version) || (m[4] ? -1 : 0);

  return cmp >= 0
    ? { code: 0, status: "ok", version, path }
    : { code: 11, status: "outdated", version, path };
}

const r = await check(process.argv.slice(2));

process.stdout.write(
  `status=${r.status} version=${r.version} min=${MIN_VERSION} path=${r.path}\n`,
);

process.exit(r.code);
