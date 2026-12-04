// Pure functions of the MCP wrapper, loaded from src/ (a temp HOME per test).
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "vitest";
import { findGraphmind } from "../src/bin/common.ts";
import { indexable } from "../src/bin/mcp.ts";

/** A stand-in graphmind binary. */
const FAKE = "#!/bin/sh\nexit 0\n";

let root = "";
let home = "";
let proj = "";
let fakeBin = "";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gmh-"));

  home = join(root, "home");

  proj = join(root, "proj");

  fakeBin = join(root, "bin");

  for (const d of [home, proj, fakeBin, join(proj, ".git")]) {
    mkdirSync(d, { recursive: true });
  }

  writeFileSync(join(fakeBin, "graphmind"), FAKE);

  chmodSync(join(fakeBin, "graphmind"), 0o755);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("a directory or non-executable graphmind earlier on PATH does not shadow the binary", () => {
  const dir = join(root, "a");
  const plain = join(root, "p");

  mkdirSync(join(dir, "graphmind"), { recursive: true });

  mkdirSync(plain);

  writeFileSync(join(plain, "graphmind"), FAKE);

  assert.equal(findGraphmind({ PATH: `${dir}:${plain}:${fakeBin}` }), join(fakeBin, "graphmind"));
});

test("home and non-git folders are not indexable", () => {
  assert.equal(indexable(root), undefined);

  assert.equal(indexable(proj), proj);
});

test("a dotfiles repo in a symlinked HOME does not make a plain folder below it indexable", () => {
  mkdirSync(join(home, ".git"));

  mkdirSync(join(home, "notes", "sub"), { recursive: true });

  symlinkSync(home, join(root, "linkhome"));

  const saved = process.env.HOME;

  process.env.HOME = join(root, "linkhome");

  try {
    assert.equal(indexable(join(home, "notes", "sub")), undefined);
  } finally {
    process.env.HOME = saved;
  }
});
