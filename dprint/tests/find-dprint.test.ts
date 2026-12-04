import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test, vi } from "vitest";
import { findDprint } from "../src/skills/dprint/find-dprint.ts";

const T0 = 1_000_000_000_000;
const RETRY_MS = 30_000;

let tmp: string;
let oldPath: string | undefined;
let oldInstall: string | undefined;

beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), "find-dprint-test-"));

  oldPath = process.env.PATH;

  oldInstall = process.env.DPRINT_INSTALL;
});

afterEach(() => {
  vi.restoreAllMocks();

  vi.useRealTimers();

  process.env.PATH = oldPath;

  if (oldInstall === undefined) {
    delete process.env.DPRINT_INSTALL;
  } else {
    process.env.DPRINT_INSTALL = oldInstall;
  }

  rmSync(tmp, { recursive: true, force: true });
});

test("a failed npx probe is cached for NPX_RETRY_MS, and a wall clock stepped back does not keep it cached", async () => {
  const bin = path.join(tmp, "bin");

  mkdirSync(bin);

  const runs = path.join(tmp, "runs");

  writeFileSync(path.join(bin, "npx"), `#!/bin/sh\necho run >> '${runs}'\nexit 1\n`);

  chmodSync(path.join(bin, "npx"), 0o755);

  process.env.PATH = bin;
  process.env.DPRINT_INSTALL = path.join(tmp, "none");

  const stderr = vi.spyOn(process.stderr, "write");

  const probes = () => (existsSync(runs) ? readFileSync(runs, "utf8").split("\n").filter(Boolean).length : 0);

  vi.useFakeTimers({ toFake: ["Date"] });

  vi.setSystemTime(T0);

  assert.equal(await findDprint(), null);

  assert.equal(probes(), 1);

  vi.setSystemTime(T0 - 3_600_000);

  assert.equal(await findDprint(), null);

  assert.equal(probes(), 2);

  vi.setSystemTime(T0 - 3_600_000 + RETRY_MS + 1000);

  assert.equal(await findDprint(), null);

  assert.equal(probes(), 3);

  assert.ok(stderr.mock.calls.some(([chunk]) => String(chunk).startsWith("find-dprint: no dprint")));
});
