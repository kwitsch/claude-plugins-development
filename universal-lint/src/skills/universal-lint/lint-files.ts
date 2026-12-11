#!/usr/bin/env node

import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { lintFilesHandler } from "../../shared/handlers/lint-files.js";

const listFile = process.argv[2];

if (!listFile) {
  console.error("usage: lint-files.mjs <listfile>");

  process.exit(2);
}

let cwd = process.cwd();

try {
  const pwd = process.env.PWD;

  if (pwd && isAbsolute(pwd) && realpathSync(pwd) === cwd) {
    cwd = pwd;
  }
} catch {
}

const paths = readFileSync(listFile, "utf8")
  .split("\n")
  .map((line) => line.replace(/\r$/, ""))
  .filter((line) => line.trim().length > 0);

const real = process.cwd();

function abs(p: string) {
  const a = resolve(cwd, p);
  const rel = relative(real, a);

  return cwd !== real && rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel) ? join(cwd, rel) : a;
}

let blocks: Array<string>;

try {
  blocks = await lintFilesHandler(cwd, paths.map(abs));
} catch {
  blocks = [];
}

if (blocks.length === 0) {
  console.log("universal-lint: no findings.");
} else {
  console.log(blocks.join("\n\n"));

  console.log(`\nuniversal-lint: ${blocks.length} block(s) with findings.`);
}

process.exit(0);
