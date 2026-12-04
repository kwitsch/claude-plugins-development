// Shared harness for the universal-lint tests (not a test file: vitest only runs *.test.ts).
// Hermetic: PATH holds only bash, node, git plus the linter stubs a test adds; HOME and CLAUDE_PLUGIN_DATA are per-test.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

/** One scratch root for the whole test file, removed when it finishes. */
const ROOT = mkdtempSync(path.join(tmpdir(), "universal-lint-test-"));

afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

/** Counter giving every `makeEnv` its own directory. */
let counter = 0;

/** A fresh isolated environment. */
export interface LintEnv {
  /** Stub directory, the whole PATH. */
  bin: string;
  /** Isolated HOME. */
  home: string;
  /** CLAUDE_PLUGIN_DATA. */
  data: string;
  /** Project directory (the hook payload's cwd). */
  cwd: string;
  /** File the recording stubs append `<name> <argv>` to. */
  record: string;
  /** Write a project file (parent directories are created); returns its absolute path. */
  file(rel: string, content?: string): string;
  /** Drop an executable bash stub into `bin`. */
  stub(name: string, ...lines: Array<string>): void;
  /** Recording stub: appends `<name> <argv>` to `$RECORD`, prints `$OUT`, exits with `exitCode`. */
  recStub(name: string, exitCode: number): void;
  /** The recorded lines. */
  lines(): Array<string>;
}

/**
 * Create a fresh isolated environment.
 *
 * @returns The environment; no linter stubs yet.
 */
export function makeEnv(): LintEnv {
  const base = path.join(ROOT, String(counter++));
  const bin = path.join(base, "bin");
  const home = path.join(base, "home");
  const data = path.join(base, "data");
  const cwd = path.join(base, "proj");

  for (const d of [bin, home, cwd]) {
    mkdirSync(d, { recursive: true });
  }

  for (const t of ["bash", "node", "git"]) {
    const src = spawnSync("sh", ["-c", `command -v ${t}`], { encoding: "utf8" }).stdout.trim();

    if (src) {
      symlinkSync(src, path.join(bin, t));
    }
  }

  const record = path.join(base, "record");

  writeFileSync(record, "");

  const env: LintEnv = {
    bin,
    home,
    data,
    cwd,
    record,
    file(rel, content = "") {
      const p = path.join(cwd, rel);

      mkdirSync(path.dirname(p), { recursive: true });

      writeFileSync(p, content);

      return p;
    },
    stub(name, ...lines) {
      const p = path.join(bin, name);

      writeFileSync(p, ["#!/usr/bin/env bash", ...lines, ""].join("\n"));

      chmodSync(p, 0o755);
    },
    recStub(name, exitCode) {
      env.stub(name, `printf "%s %s\\n" "${name}" "$*" >> "$RECORD"`, String.raw`printf '%s\n' "$OUT"`, `exit ${exitCode}`);
    },
    lines: () => readFileSync(record, "utf8").split("\n").filter(Boolean),
  };

  return env;
}
