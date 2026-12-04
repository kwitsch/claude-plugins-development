// Unit tests of the exports of src/hooks/lint-core.ts (ported from test/universal-lint/registry.test.mjs).
import assert from "node:assert/strict";
import type { SpawnSyncReturns } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { test, vi } from "vitest";
import { acquireSlot, admitGit, buildArgv, classifyCheckstyleOutput, classifyExit, coalesceProjectCheck, configExists, editRanges, FILE_CHANGED_SLOTS, fileChangedHandler, gateFinding, GIT_GATE_MAX, hasProjectMarkdownlintConfig, hasProjectYamllintConfig, isToolAvailable, lintFileHandler, lintFilesHandler, looksLikeSolutionStyleTsconfig, onPath, oxlintConfigTypeChecks, recordWritten, REGISTRY, resolveCargoManifest, resolveCheckstyleConfig, resolveLintTarget, resolveOxlintConfig, resolveTsconfig, runInCall, scopedTarget, slotDeadlineMs, stripTrailingCommas, truncate, tsBuildInfoPathFor, tscOutputHasSourceDiagnostic, WATCH_LIMIT, writtenContent } from "../src/hooks/lint-core.ts";
import { makeEnv } from "./support/lint-hook.ts";

/** Lets pending promise callbacks and queued I/O callbacks run once. */
const flush = (): Promise<void> =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

/** The hook input type; the tests pass partial payloads on purpose (a Write, a missing patch). */
type HookInput = Parameters<typeof writtenContent>[0];

// The handler tests below call lintFileHandler in this process: report findings at once, no settle window (F34).
process.env.UNIVERSAL_LINT_SETTLE_MS = "0";

const shellcheck = REGISTRY.shell.chain[0];
const checkstyle = REGISTRY.java.chain[0];
const ruff = REGISTRY.python.chain[0];
const golangciLint = REGISTRY.go.chain[0];
const goVet = REGISTRY.go.chain[1];

test("REGISTRY: chain of 1 for five languages, chain of 2 for go", () => {
  assert.equal(REGISTRY.shell.chain.length, 1);

  assert.equal(REGISTRY.java.chain.length, 1);

  assert.equal(REGISTRY.kotlin.chain.length, 1);

  assert.equal(REGISTRY.jsts.chain.length, 1);

  assert.equal(REGISTRY.python.chain.length, 1);

  assert.equal(REGISTRY.go.chain.length, 2);

  assert.equal(golangciLint.name, "golangci-lint");

  assert.equal(goVet.name, "go");
});

test("no chain entry ever carries a --fix/--format/--write-equivalent flag", () => {
  const banned = /^--?(fix|format|write|replace)$/i;

  for (const lang of Object.values(REGISTRY)) {
    for (const tool of lang.chain) {
      assert.ok(
        tool.args.every((a) => !banned.test(a)),
        `${tool.name} args ${JSON.stringify(tool.args)} contain a fix/format flag`,
      );
    }
  }
});

test("buildArgv: plain tool appends the resolved file last", () => {
  assert.deepEqual(buildArgv(shellcheck, "/proj/a.sh", "/proj"), ["/proj/a.sh"]);
});

test("buildArgv: ruff check keeps its subcommand before the file and forces the project's exclude", () => {
  // Without --force-exclude ruff lints an explicitly passed file even when extend-exclude covers it.
  assert.deepEqual(buildArgv(ruff, "/proj/a.py", "/proj"), ["check", "--force-exclude", "/proj/a.py"]);
});

test("buildArgv: go entries target the directory, not the file", () => {
  assert.deepEqual(buildArgv(goVet, "/proj/pkg/a.go", "/proj"), ["vet", "/proj/pkg"]);

  assert.deepEqual(buildArgv(golangciLint, "/proj/pkg/a.go", "/proj"), ["run", "/proj/pkg"]);
});

test("buildArgv: checkstyle injects -c <resolved config> before the file", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-cs-"));

  assert.deepEqual(buildArgv(checkstyle, path.join(dir, "A.java"), dir), ["-c", "/google_checks.xml", path.join(dir, "A.java")]);
});

test("resolveCheckstyleConfig: finds checkstyle.xml walking up to cwd", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-cs-"));

  writeFileSync(path.join(root, "checkstyle.xml"), "<module name=\"Checker\"/>");

  const sub = path.join(root, "src", "main");

  mkdirSync(sub, { recursive: true });

  assert.equal(resolveCheckstyleConfig(sub, root), path.join(root, "checkstyle.xml"));
});

test("resolveCheckstyleConfig: finds config/checkstyle/checkstyle.xml", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-cs-"));

  mkdirSync(path.join(root, "config", "checkstyle"), { recursive: true });

  writeFileSync(path.join(root, "config", "checkstyle", "checkstyle.xml"), "<module name=\"Checker\"/>");

  assert.equal(resolveCheckstyleConfig(root, root), path.join(root, "config", "checkstyle", "checkstyle.xml"));
});

test("resolveCheckstyleConfig: nothing found -> null", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-cs-"));

  assert.equal(resolveCheckstyleConfig(dir, dir), null);
});

test("classifyExit: shellcheck/ktlint/eslint/oxlint/ruff/golangci-lint/yamllint/markdownlint-cli2/markdownlint share the 0-clean/1-issues/else-skip contract", () => {
  for (const name of ["shellcheck", "ktlint", "eslint", "oxlint", "ruff", "golangci-lint", "yamllint", "markdownlint-cli2", "markdownlint"]) {
    assert.equal(classifyExit(name, 0), "clean");

    assert.equal(classifyExit(name, 1), "issues");

    assert.equal(classifyExit(name, 2), "skip");
  }
});

test("classifyExit: go (go vet) is clean-vs-nonzero only, no skip bucket", () => {
  assert.equal(classifyExit("go", 0), "clean");

  assert.equal(classifyExit("go", 1), "issues");

  assert.equal(classifyExit("go", 2), "issues");
});

test("classifyExit: null status (signal-killed) always skips, any tool", () => {
  assert.equal(classifyExit("eslint", null), "skip");

  assert.equal(classifyExit("go", null), "skip");
});

test("classifyExit: unknown tool name skips", () => {
  assert.equal(classifyExit("mystery-tool", 0), "skip");
});

test("classifyCheckstyleOutput: boilerplate only -> clean", () => {
  const r = classifyCheckstyleOutput("Starting audit...\nAudit done.\n");

  assert.equal(r.status, "clean");

  assert.equal(r.text, "");
});

test("classifyCheckstyleOutput: boilerplate + violation lines -> issues (exit-code-independent)", () => {
  const r = classifyCheckstyleOutput("Starting audit...\n[WARN] /proj/A.java:3: Missing a Javadoc comment. [JavadocType]\nAudit done.\n");

  assert.equal(r.status, "issues");

  assert.match(r.text, /JavadocType/);
});

test("classifyCheckstyleOutput: no trailing 'Audit done.' -> skip (crash/misconfig)", () => {
  const r = classifyCheckstyleOutput("Exception in thread \"main\" java.lang.RuntimeException\n");

  assert.equal(r.status, "skip");
});

test("truncate: short text passes through unchanged (trimmed)", () => {
  assert.equal(truncate("  hello\n"), "hello");
});

test("truncate: collapses 3+ blank lines to 1", () => {
  assert.equal(truncate("a\n\n\n\nb"), "a\n\nb");
});

test("truncate: caps at MAX_CONTEXT_CHARS and marks truncation", () => {
  const long = "x".repeat(5000);
  const out = truncate(long);

  assert.ok(out.length < long.length);

  assert.ok(out.endsWith("… (truncated)"));
});

test("REGISTRY: npmSpec carried by eslint (jsts) and both markdown tools; not by yaml/shell/java/kotlin/python/go", () => {
  assert.equal(REGISTRY.jsts.chain[0].npmSpec, "eslint");

  assert.equal(REGISTRY.markdown.chain[0].npmSpec, "markdownlint-cli2");

  assert.equal(REGISTRY.markdown.chain[1].npmSpec, "markdownlint-cli");

  for (const lang of ["shell", "java", "kotlin", "python", "go", "yaml", "rust"]) {
    for (const tool of REGISTRY[lang].chain) {
      assert.equal(tool.npmSpec, undefined);
    }
  }
});

test("REGISTRY: chain of 1 for yaml (yamllint), chain of 2 for markdown (cli2 -> cli); no json entry", () => {
  assert.equal(REGISTRY.yaml.chain.length, 1);

  assert.equal(REGISTRY.yaml.chain[0].name, "yamllint");

  assert.equal(REGISTRY.markdown.chain.length, 2);

  assert.equal(REGISTRY.markdown.chain[0].name, "markdownlint-cli2");

  assert.equal(REGISTRY.markdown.chain[1].name, "markdownlint");

  assert.equal(REGISTRY.json, undefined);
});

test("isToolAvailable: true when the tool itself is on PATH", () => {
  assert.equal(isToolAvailable({ name: "shellcheck", args: [] }, true, false), true);

  assert.equal(isToolAvailable({ name: "eslint", args: [], npmSpec: "eslint" }, true, false), true);
});

test("isToolAvailable: true via npx only when npmSpec is set and npx is on PATH", () => {
  assert.equal(isToolAvailable({ name: "eslint", args: [], npmSpec: "eslint" }, false, true), true);

  assert.equal(isToolAvailable({ name: "eslint", args: [], npmSpec: "eslint" }, false, false), false);

  assert.equal(isToolAvailable({ name: "shellcheck", args: [] }, false, true), false);
});

test("REGISTRY: css chain of 1 (stylelint), carries npmSpec", () => {
  assert.equal(REGISTRY.css.chain.length, 1);

  assert.equal(REGISTRY.css.chain[0].name, "stylelint");

  assert.equal(REGISTRY.css.chain[0].npmSpec, "stylelint");
});

test("classifyExit: stylelint is 0-clean/2-issues/else-skip (NOT the shared 0/1/else contract)", () => {
  assert.equal(classifyExit("stylelint", 0), "clean");

  assert.equal(classifyExit("stylelint", 1), "skip");

  assert.equal(classifyExit("stylelint", 2), "issues");

  assert.equal(classifyExit("stylelint", 64), "skip");

  assert.equal(classifyExit("stylelint", 78), "skip");
});

test("classifyExit: tsc is 0-clean/1-or-2-issues/else-skip (empirically verified across both tsc v6.0.3 and TypeScript 7.0's native compiler)", () => {
  assert.equal(classifyExit("tsc", 0), "clean");

  assert.equal(classifyExit("tsc", 1), "issues");

  assert.equal(classifyExit("tsc", 2), "issues");

  assert.equal(classifyExit("tsc", 64), "skip");
});

test("tscOutputHasSourceDiagnostic: true for a real diagnostic anchored to a .ts/.tsx/.mts/.cts location", () => {
  assert.equal(tscOutputHasSourceDiagnostic("a.ts(1,1): error TS2322: bad"), true);

  assert.equal(tscOutputHasSourceDiagnostic("src/a.tsx:1:1 - error TS2322: bad"), true);

  assert.equal(tscOutputHasSourceDiagnostic("a.mts(1,1): error TS2322: bad"), true);

  assert.equal(tscOutputHasSourceDiagnostic("a.cts:1:1 - error TS2322: bad"), true);
});

test("tscOutputHasSourceDiagnostic: false for a pure project/config-loading failure (no source-file location)", () => {
  assert.equal(tscOutputHasSourceDiagnostic("error TS5083: Cannot read file '/proj/missing-base.json'."), false);

  assert.equal(tscOutputHasSourceDiagnostic("error TS5058: The specified path does not exist: '/proj/tsconfig.json'."), false);

  assert.equal(tscOutputHasSourceDiagnostic("tsconfig.json(1,44): error TS6046: invalid --target value"), false);
});

test("tscOutputHasSourceDiagnostic: true when a config failure and a real diagnostic are both present", () => {
  const combined = "error TS5083: Cannot read file '/proj/missing-base.json'.\na.ts(1,1): error TS2322: bad";

  assert.equal(tscOutputHasSourceDiagnostic(combined), true);
});

test("tscOutputHasSourceDiagnostic: matches through ANSI color codes (real tsc output is colorized even when piped)", () => {
  const colorized = "\u001b[96ma.ts\u001b[0m:\u001b[93m1\u001b[0m:\u001b[93m7\u001b[0m - \u001b[91merror\u001b[0m TS2322: bad";

  assert.equal(tscOutputHasSourceDiagnostic(colorized), true);
});

test("resolveTsconfig: finds tsconfig.json walking up to cwd", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-ts-"));

  writeFileSync(path.join(root, "tsconfig.json"), "{\"compilerOptions\":{},\"include\":[\"*.ts\"]}");

  const sub = path.join(root, "src");

  mkdirSync(sub, { recursive: true });

  assert.equal(resolveTsconfig(sub, root), path.join(root, "tsconfig.json"));
});

test("resolveTsconfig: nothing found -> null", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-ts-"));

  assert.equal(resolveTsconfig(dir, dir), null);
});

test("resolveTsconfig: solution-style tsconfig (references, no files/include) is skipped, keeps walking, -> null when nothing else found", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-ts-"));

  writeFileSync(path.join(root, "tsconfig.json"), "{\"files\":[],\"references\":[{\"path\":\"./pkg\"}]}");

  const sub = path.join(root, "src");

  mkdirSync(sub, { recursive: true });

  assert.equal(resolveTsconfig(sub, root), null);
});

test("resolveTsconfig: solution-style nearer file is skipped in favor of a real one further up", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-ts-"));

  writeFileSync(path.join(root, "tsconfig.json"), "{\"compilerOptions\":{},\"include\":[\"**/*.ts\"]}");

  const sub = path.join(root, "pkg");

  mkdirSync(sub, { recursive: true });

  writeFileSync(path.join(sub, "tsconfig.json"), "{\"files\":[],\"references\":[{\"path\":\"./other\"}]}");

  assert.equal(resolveTsconfig(sub, root), path.join(root, "tsconfig.json"));
});

test("resolveTsconfig: unreadable tsconfig.json (a directory of that name -> EISDIR) is treated as absent, walk continues upward", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-ts-"));

  writeFileSync(path.join(root, "tsconfig.json"), "{\"compilerOptions\":{},\"include\":[\"*.ts\"]}");

  const sub = path.join(root, "pkg");

  // a directory named tsconfig.json: existsSync -> true, readFileSync -> EISDIR
  mkdirSync(path.join(sub, "tsconfig.json"), { recursive: true });

  assert.equal(resolveTsconfig(sub, root), path.join(root, "tsconfig.json"));
});

test("looksLikeSolutionStyleTsconfig: references with no files/include -> true", () => {
  assert.equal(looksLikeSolutionStyleTsconfig("{\n  \"files\": [],\n  \"references\": [{\"path\": \"./pkg\"}]\n}"), true);
});

test("looksLikeSolutionStyleTsconfig: references with files AND include absent (tsc default include) -> false", () => {
  assert.equal(looksLikeSolutionStyleTsconfig("{\"references\":[{\"path\":\"./lib\"}]}"), false);
});

test("looksLikeSolutionStyleTsconfig: references alongside include -> false", () => {
  assert.equal(looksLikeSolutionStyleTsconfig("{\n  \"include\": [\"src/**/*.ts\"],\n  \"references\": [{\"path\": \"./pkg\"}]\n}"), false);
});

test("looksLikeSolutionStyleTsconfig: no references at all -> false", () => {
  assert.equal(looksLikeSolutionStyleTsconfig("{\n  \"compilerOptions\": {}\n}"), false);
});

test("looksLikeSolutionStyleTsconfig: a // comment mentioning the literal '\"references\":' text doesn't misclassify a normal default-discovery config (no include/files at all)", () => {
  assert.equal(looksLikeSolutionStyleTsconfig("{\n  // mentions \"references\": here for docs, not a real key\n  \"compilerOptions\": {}\n}"), false);
});

test("looksLikeSolutionStyleTsconfig: a /* */ comment mentioning the literal '\"references\":' text doesn't misclassify a normal default-discovery config", () => {
  assert.equal(looksLikeSolutionStyleTsconfig("{\n  /* mentions \"references\": here for docs */\n  \"compilerOptions\": {}\n}"), false);
});

test("looksLikeSolutionStyleTsconfig: a genuine solution-style config with an unrelated comment is still detected", () => {
  assert.equal(looksLikeSolutionStyleTsconfig("{\n  // solution file, compiles nothing directly\n  \"files\": [],\n  \"references\": [{\"path\": \"./pkg\"}]\n}"), true);
});

test("looksLikeSolutionStyleTsconfig: a string value containing // is not misread as a comment start (files array entry survives stripping)", () => {
  assert.equal(
    looksLikeSolutionStyleTsconfig("{\n  \"files\": [\"http://example/a.ts\"],\n  \"references\": [{\"path\": \"./pkg\"}]\n}"),
    false, // files has a real non-empty entry -> not solution-style
  );
});

test("tsBuildInfoPathFor: stable for the same tsconfig path, differs for a different one", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-ts-"));
  const a = path.join(dir, "tsconfig.json");

  writeFileSync(a, "{}");

  const p1 = tsBuildInfoPathFor(a);
  const p2 = tsBuildInfoPathFor(a);

  assert.equal(p1, p2);

  const otherDir = mkdtempSync(path.join(tmpdir(), "ul-ts-"));
  const b = path.join(otherDir, "tsconfig.json");

  writeFileSync(b, "{}");

  assert.notEqual(p1, tsBuildInfoPathFor(b));
});

test("tsBuildInfoPathFor: respects CLAUDE_PLUGIN_DATA when set", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-ts-"));
  const tsconfig = path.join(dir, "tsconfig.json");

  writeFileSync(tsconfig, "{}");

  const dataDir = mkdtempSync(path.join(tmpdir(), "ul-data-"));
  const prev = process.env.CLAUDE_PLUGIN_DATA;

  process.env.CLAUDE_PLUGIN_DATA = dataDir;

  try {
    const p = tsBuildInfoPathFor(tsconfig);

    assert.ok(p.startsWith(dataDir));
  } finally {
    if (prev === undefined) {
      delete process.env.CLAUDE_PLUGIN_DATA;
    } else {
      process.env.CLAUDE_PLUGIN_DATA = prev;
    }
  }
});

test("tsBuildInfoPathFor: falls back to the OS temp dir (not cwd/'.') when CLAUDE_PLUGIN_DATA is unset -- never lands inside the project tree", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-ts-"));
  const tsconfig = path.join(dir, "tsconfig.json");

  writeFileSync(tsconfig, "{}");

  const prev = process.env.CLAUDE_PLUGIN_DATA;

  delete process.env.CLAUDE_PLUGIN_DATA;

  try {
    const p = tsBuildInfoPathFor(tsconfig);

    assert.ok(!p.startsWith(dir), `expected outside ${dir}, got ${p}`);

    assert.ok(p.startsWith(tmpdir()));
  } finally {
    if (prev !== undefined) {
      process.env.CLAUDE_PLUGIN_DATA = prev;
    }
  }
});

test("slotDeadlineMs: the FileChanged slot wait stops at 85 s minus the file's lint reservation (.ts 75 s, .rs 45 s, other 30 s)", () => {
  assert.equal(slotDeadlineMs(".ts"), 10_000);

  assert.equal(slotDeadlineMs(".rs"), 40_000);

  assert.equal(slotDeadlineMs(".sh"), 55_000);
});

// The stale-slot cases (dead pid, mtime 90 s old or ahead) are gone with slotStale: the slots live in the server's memory.
test("acquireSlot: FILE_CHANGED_SLOTS slots, a waiter gives up at its deadline, releases serve waiters in arrival order", async () => {
  const held: Array<() => void> = [];

  for (let i = 0; i < FILE_CHANGED_SLOTS; i++) {
    const r = await acquireSlot(0);

    assert.ok(r);

    held.push(r);
  }

  assert.equal(await acquireSlot(0), null, "deadline already past: one try, no wait");

  const order: Array<number> = [];
  const w1 = acquireSlot(1e12).then((r) => (order.push(1), r));
  const w2 = acquireSlot(1e12).then((r) => (order.push(2), r));

  held[0]();

  const r1 = await w1;

  assert.deepEqual(order, [1]);

  held[0]();

  r1?.();

  const r2 = await w2;

  assert.deepEqual(order, [1, 2]);

  r2?.();

  for (const r of held.slice(1)) {
    r();
  }

  const again = await acquireSlot(0);

  assert.ok(again, "a double release frees one slot only; all slots are free again");

  again();
});

test("onPath: a miss is trusted for PROBE_MISS_TTL_MS, a miss dated in the future counts as expired", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "onpath-"));
  const oldPath = process.env.PATH;

  process.env.PATH = dir;

  const bin = path.join(dir, "ttl-probe-tool");

  /** Puts an executable of the probed name into the one PATH directory. */
  const install = (): void => {
    writeFileSync(bin, "#!/bin/sh\n");

    chmodSync(bin, 0o755);
  };

  /** One probe in its own call context: the per-call memo starts empty, only the server's store carries over. */
  const probe = (): Promise<boolean> => runInCall(new AbortController().signal, () => Promise.resolve(onPath("ttl-probe-tool")));
  const t = Date.now();
  const now = vi.spyOn(Date, "now").mockReturnValue(t);

  try {
    assert.equal(await probe(), false, "absent: a miss is stored");

    install();

    now.mockReturnValue(t + 9 * 60_000);

    assert.equal(await probe(), false, "9 min later the miss is still trusted: no PATH scan");

    now.mockReturnValue(t + 11 * 60_000);

    assert.equal(await probe(), true, "past the TTL PATH is scanned again");

    rmSync(bin);

    now.mockReturnValue(t + 60 * 60_000);

    assert.equal(await probe(), false, "the stored hit is gone: a miss, dated an hour ahead");

    install();

    now.mockReturnValue(t);

    assert.equal(await probe(), true, "the clock stepped back: a miss dated in the future counts as expired");
  } finally {
    now.mockRestore();

    process.env.PATH = oldPath;

    rmSync(dir, { recursive: true, force: true });
  }
});

test("admitGit: GIT_GATE_MAX concurrent spawns, further callers wait in arrival order, a double release frees one spawn only", async () => {
  const held: Array<() => void> = [];

  for (let i = 0; i < GIT_GATE_MAX; i++) {
    held.push(await admitGit());
  }

  const order: Array<number> = [];
  const w1 = admitGit().then((r) => (order.push(1), r));
  const w2 = admitGit().then((r) => (order.push(2), r));

  await flush();

  assert.deepEqual(order, [], "every spawn is taken: both wait");

  held[0]();

  const r1 = await w1;

  assert.deepEqual(order, [1]);

  held[0](); // a second release does nothing: w2 keeps waiting

  await flush();

  assert.deepEqual(order, [1]);

  r1();

  const r2 = await w2;

  assert.deepEqual(order, [1, 2]);

  r2();

  for (const r of held.slice(1)) {
    r();
  }

  const again: Array<() => void> = [];

  for (let i = 0; i < GIT_GATE_MAX; i++) {
    again.push(await admitGit());
  } // all spawns are free again: none of these waits

  for (const r of again) {
    r();
  }
});

test("acquireSlot: a waiter whose deadline passes gets null and is no longer served", async () => {
  const held: Array<() => void> = [];

  for (let i = 0; i < FILE_CHANGED_SLOTS; i++) {
    const r = await acquireSlot(0);

    assert.ok(r);

    held.push(r);
  }

  // uptime + 50 ms: a short wait that runs out while every slot is held
  assert.equal(await acquireSlot(process.uptime() * 1000 + 50), null);

  for (const r of held) {
    r();
  }

  const all: Array<() => void> = [];

  for (let i = 0; i < FILE_CHANGED_SLOTS; i++) {
    const r = await acquireSlot(0);

    assert.ok(r, "the timed-out waiter took no slot");

    all.push(r);
  }

  for (const r of all) {
    r();
  }
});

/**
 * A counting stand-in for coalesceProjectCheck's async `run`.
 *
 * @param result - Fields merged over a clean spawn result (status 0, no error, no signal).
 * @param inside - Awaited during each run (holds the lock while it is pending).
 * @returns The `run` function and its call counter.
 */
function stubRun(result: Partial<SpawnSyncReturns<string>> = {}, inside: () => void | Promise<void> = () => {}): { run: () => Promise<SpawnSyncReturns<string>>; calls: { n: number } } {
  const calls = { n: 0 };

  const run = async (): Promise<SpawnSyncReturns<string>> => {
    calls.n++;

    await inside();

    return { status: 0, stdout: "", stderr: "", error: undefined, signal: null, ...result } as SpawnSyncReturns<string>;
  };

  return { run, calls };
}

/**
 * A fresh `.ts` file whose ctime lies at least 20 ms in the past (file timestamps use the coarse kernel clock, up to
 * one tick behind `Date.now()`), so a run started now covers it.
 *
 * @returns The file path.
 */
async function oldFile(): Promise<string> {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "ul-pc-")), "a.ts");

  writeFileSync(file, "export const a = 1;\n");

  const past = new Date(Date.now() - 5000);

  utimesSync(file, past, past); // older than any stamp written from here on

  return file;
}

// Removed with the file store: the planted future-dated `.last` stamp and the lock held by a dead pid (nothing can plant either in memory).
test("coalesceProjectCheck: without a stamp it runs once and a second call for the same file and session is covered (null)", async () => {
  const file = await oldFile();

  const { run, calls } = stubRun();

  assert.equal((await coalesceProjectCheck("m1", file, 45_000, run))?.status, 0);

  assert.equal(calls.n, 1);

  assert.equal(await coalesceProjectCheck("m1", file, 45_000, run), null);

  assert.equal(calls.n, 1);
});

test("coalesceProjectCheck: the coverage stamp is per session: another session runs again, the same session is covered", async () => {
  const file = await oldFile();

  const { run, calls } = stubRun();

  assert.equal((await coalesceProjectCheck("m2", file, 45_000, run, "s1"))?.status, 0);

  assert.equal((await coalesceProjectCheck("m2", file, 45_000, run, "s2"))?.status, 0);

  assert.equal(calls.n, 2);

  assert.equal(await coalesceProjectCheck("m2", file, 45_000, run, "s1"), null);

  assert.equal(calls.n, 2);
});

test("coalesceProjectCheck: a file changed after the run is not covered", async () => {
  const file = await oldFile();

  const { run, calls } = stubRun();

  await coalesceProjectCheck("m3", file, 45_000, run);

  writeFileSync(file, "export const a = 2;\n");

  const later = new Date(Date.now() + 5000);

  utimesSync(file, later, later); // newer than the stamp the run wrote

  assert.equal((await coalesceProjectCheck("m3", file, 45_000, run))?.status, 0);

  assert.equal(calls.n, 2);
});

test("coalesceProjectCheck: an errored run is returned, writes no stamp (the next call runs) and releases the lock (the next call does not wait)", async () => {
  const file = await oldFile();

  const { run, calls } = stubRun({ error: new Error("x") });

  assert.equal((await coalesceProjectCheck("m4", file, 45_000, run))?.error?.message, "x");

  assert.equal((await coalesceProjectCheck("m4", file, 45_000, run))?.error?.message, "x");

  assert.equal(calls.n, 2);
});

test("coalesceProjectCheck: a throwing run releases the lock", async () => {
  const file = await oldFile();

  await assert.rejects(coalesceProjectCheck("m5", file, 45_000, () => Promise.reject(new Error("boom"))), /boom/);

  const { run, calls } = stubRun();

  assert.equal((await coalesceProjectCheck("m5", file, 45_000, run))?.status, 0);

  assert.equal(calls.n, 1);
});

test("coalesceProjectCheck: a second caller waits while the first runs and is then covered", async () => {
  const file = await oldFile();

  let open = (): void => {};

  const gate = new Promise<void>((r) => {
    open = r;
  });

  const { run, calls } = stubRun({}, () => gate);
  const first = coalesceProjectCheck("m6", file, 45_000, run);
  const second = coalesceProjectCheck("m6", file, 45_000, run);

  assert.equal(await Promise.race([second.then(() => "done"), sleep(150).then(() => "pending")]), "pending");

  open();

  assert.equal((await first)?.status, 0);

  assert.equal(await second, null);

  assert.equal(calls.n, 1);
});

test("coalesceProjectCheck: past the lock-wait deadline it runs unlocked", async () => {
  const file = await oldFile();

  let open = (): void => {};

  const gate = new Promise<void>((r) => {
    open = r;
  });

  const { run, calls } = stubRun({}, () => gate);
  const first = coalesceProjectCheck("m7", file, 45_000, run);
  // reserveMs 1e9: FILE_CHANGED_BUDGET_MS - reserveMs is already past, so no wait for the held lock
  const second = coalesceProjectCheck("m7", file, 1e9, run);

  await flush();

  assert.equal(calls.n, 2);

  open();

  assert.equal((await second)?.status, 0);

  assert.equal((await first)?.status, 0);
});

test("REGISTRY: yaml/markdown chain entries carry their line-length guard flags", () => {
  assert.equal(REGISTRY.yaml.chain[0].guardYamlLineLength, true);

  assert.equal(REGISTRY.markdown.chain[0].guardMarkdownLineLength, true);

  assert.equal(REGISTRY.markdown.chain[1].guardMarkdownLineLength, true);
});

test("hasProjectYamllintConfig: finds .yamllint directly in cwd", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-yl-"));

  writeFileSync(path.join(dir, ".yamllint"), "extends: default\n");

  assert.equal(hasProjectYamllintConfig(dir), true);
});

test("hasProjectYamllintConfig: finds .yamllint.yaml / .yamllint.yml variants", () => {
  const dirA = mkdtempSync(path.join(tmpdir(), "ul-yl-"));

  writeFileSync(path.join(dirA, ".yamllint.yaml"), "extends: default\n");

  assert.equal(hasProjectYamllintConfig(dirA), true);

  const dirB = mkdtempSync(path.join(tmpdir(), "ul-yl-"));

  writeFileSync(path.join(dirB, ".yamllint.yml"), "extends: default\n");

  assert.equal(hasProjectYamllintConfig(dirB), true);
});

test("hasProjectYamllintConfig: nothing found -> false", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-yl-"));

  assert.equal(hasProjectYamllintConfig(dir), false);
});

test("hasProjectYamllintConfig: a config in the user's home directory is found (yamllint checks there too before stopping)", () => {
  const fakeHome = mkdtempSync(path.join(tmpdir(), "ul-yl-home-"));

  writeFileSync(path.join(fakeHome, ".yamllint"), "extends: default\n");

  const sub = path.join(fakeHome, "proj");

  mkdirSync(sub, { recursive: true });

  const prevHome = process.env.HOME;

  process.env.HOME = fakeHome;

  try {
    assert.equal(hasProjectYamllintConfig(sub), true);
  } finally {
    if (prevHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = prevHome;
    }
  }
});

test("hasProjectMarkdownlintConfig: finds a markdownlint-cli2 config", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-md-"));

  writeFileSync(path.join(dir, ".markdownlint-cli2.jsonc"), "{}");

  assert.equal(hasProjectMarkdownlintConfig(dir), true);
});

test("hasProjectMarkdownlintConfig: finds a legacy .markdownlint.json walking up from a nested file dir", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-md-"));

  writeFileSync(path.join(root, ".markdownlint.json"), "{}");

  const sub = path.join(root, "docs");

  mkdirSync(sub, { recursive: true });

  assert.equal(hasProjectMarkdownlintConfig(sub), true);
});

test("hasProjectMarkdownlintConfig: nothing found -> false", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-md-"));

  assert.equal(hasProjectMarkdownlintConfig(dir), false);
});

test("buildArgv: yamllint gets -d line-length-disable override when no project .yamllint exists", () => {
  const yamllint = REGISTRY.yaml.chain[0];
  const dir = mkdtempSync(path.join(tmpdir(), "ul-yl-"));
  // Isolate from the developer's own ~/.yamllint, ~/.config/yamllint/config and YAMLLINT_CONFIG_FILE.
  const keys = ["HOME", "XDG_CONFIG_HOME", "YAMLLINT_CONFIG_FILE"] as const;
  const prev = keys.map((k) => process.env[k]);

  process.env.HOME = mkdtempSync(path.join(tmpdir(), "ul-yl-home-"));

  delete process.env.XDG_CONFIG_HOME;

  delete process.env.YAMLLINT_CONFIG_FILE;

  try {
    assert.deepEqual(buildArgv(yamllint, path.join(dir, "a.yaml"), dir), ["-d", "{extends: default, rules: {line-length: disable}}", "./a.yaml"]);
  } finally {
    keys.forEach((k, i) => {
      if (prev[i] === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = prev[i];
      }
    });
  }
});

test("buildArgv: yamllint runs bare when a project .yamllint exists", () => {
  const yamllint = REGISTRY.yaml.chain[0];
  const dir = mkdtempSync(path.join(tmpdir(), "ul-yl-"));

  writeFileSync(path.join(dir, ".yamllint"), "extends: default\n");

  assert.deepEqual(buildArgv(yamllint, path.join(dir, "a.yaml"), dir), ["./a.yaml"]);
});

test("buildArgv: yamllint's target is ./<path relative to the spawn cwd> (its anchored `ignore` patterns never match an absolute path)", () => {
  const yamllint = REGISTRY.yaml.chain[0];
  const dir = mkdtempSync(path.join(tmpdir(), "ul-yl-"));

  writeFileSync(path.join(dir, ".yamllint"), "extends: default\n");

  assert.deepEqual(buildArgv(yamllint, path.join(dir, "gen", "a.yaml"), dir), ["./gen/a.yaml"]);

  assert.deepEqual(buildArgv(yamllint, path.join(dir, "gen", "-x.yaml"), dir, undefined, path.join(dir, "gen")), ["./-x.yaml"]);
});

test("buildArgv: markdownlint-cli2 gets --config <MD013-off file in CLAUDE_PLUGIN_DATA> when no project config exists", () => {
  const markdownlintCli2 = REGISTRY.markdown.chain[0];
  const dir = mkdtempSync(path.join(tmpdir(), "ul-md-"));
  const dataDir = mkdtempSync(path.join(tmpdir(), "ul-data-"));
  const prev = process.env.CLAUDE_PLUGIN_DATA;

  process.env.CLAUDE_PLUGIN_DATA = dataDir;

  try {
    const argv = buildArgv(markdownlintCli2, path.join(dir, "a.md"), dir);
    const cfg = path.join(dataDir, "markdownlint-no-line-length.json");

    assert.deepEqual(argv, ["--no-globs", "--config", cfg, `:${path.join(dir, "a.md")}`]);

    assert.deepEqual(JSON.parse(readFileSync(cfg, "utf8")), { MD013: false });
  } finally {
    if (prev === undefined) {
      delete process.env.CLAUDE_PLUGIN_DATA;
    } else {
      process.env.CLAUDE_PLUGIN_DATA = prev;
    }
  }
});

test("buildArgv: markdownlint-cli2 runs with only --no-globs when a project config exists", () => {
  const markdownlintCli2 = REGISTRY.markdown.chain[0];
  const dir = mkdtempSync(path.join(tmpdir(), "ul-md-"));

  writeFileSync(path.join(dir, ".markdownlint.json"), "{}");

  assert.deepEqual(buildArgv(markdownlintCli2, path.join(dir, "a.md"), dir), ["--no-globs", `:${path.join(dir, "a.md")}`]);
});

test("buildArgv: classic markdownlint runs bare with a .markdownlintrc (rc config) above the file; cli2 keeps its guard", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-md-"));

  writeFileSync(path.join(root, ".markdownlintrc"), "{\"MD013\": {\"line_length\": 20}}");

  const sub = path.join(root, "docs");

  mkdirSync(sub, { recursive: true });

  const file = path.join(sub, "a.md");
  const dataDir = mkdtempSync(path.join(tmpdir(), "ul-data-"));
  const prev = process.env.CLAUDE_PLUGIN_DATA;

  process.env.CLAUDE_PLUGIN_DATA = dataDir;

  try {
    assert.deepEqual(buildArgv(REGISTRY.markdown.chain[1], file, root), [file]);

    assert.deepEqual(buildArgv(REGISTRY.markdown.chain[0], file, root), ["--no-globs", "--config", path.join(dataDir, "markdownlint-no-line-length.json"), `:${file}`]);
  } finally {
    if (prev === undefined) {
      delete process.env.CLAUDE_PLUGIN_DATA;
    } else {
      process.env.CLAUDE_PLUGIN_DATA = prev;
    }
  }
});

test("buildArgv: classic markdownlint keeps the guard for configs it never reads (below the spawn cwd, missing $markdownlint_config)", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-md-"));
  const sub = path.join(root, "sub");

  mkdirSync(sub, { recursive: true });

  writeFileSync(path.join(sub, ".markdownlintrc"), "{\"MD009\": false}");

  writeFileSync(path.join(sub, ".markdownlint.json"), "{\"MD009\": false}");

  const file = path.join(sub, "a.md");
  const dataDir = mkdtempSync(path.join(tmpdir(), "ul-data-"));
  const guarded = [path.join(dataDir, "markdownlint-no-line-length.json"), file];
  const prev = { data: process.env.CLAUDE_PLUGIN_DATA, home: process.env.HOME, env: process.env.markdownlint_config };

  process.env.CLAUDE_PLUGIN_DATA = dataDir;
  process.env.HOME = mkdtempSync(path.join(tmpdir(), "ul-home-"));
  process.env.markdownlint_config = path.join(root, "missing.json");

  try {
    const classic = REGISTRY.markdown.chain[1];

    assert.deepEqual(buildArgv(classic, file, root), ["--config", ...guarded]);

    // spawned in sub (a local package root there): markdownlint reads sub's configs
    assert.deepEqual(buildArgv(classic, file, root, null, sub), [file]);

    writeFileSync(path.join(root, ".markdownlint.yaml"), "MD009: false\n");

    assert.deepEqual(buildArgv(classic, file, root), [file]);
  } finally {
    for (const [k, v] of [["CLAUDE_PLUGIN_DATA", prev.data], ["HOME", prev.home], ["markdownlint_config", prev.env]] as const) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
});

test("symlinked spawn cwd: classic markdownlint's .markdownlintrc and yamllint's project config are found above the REAL cwd only", () => {
  const top = mkdtempSync(path.join(tmpdir(), "ul-symcwd-"));
  const real = path.join(top, "real", "proj");

  mkdirSync(real, { recursive: true });

  mkdirSync(path.join(top, "lex"));

  const lex = path.join(top, "lex", "proj");

  symlinkSync(real, lex);

  writeFileSync(path.join(top, "real", ".markdownlintrc"), "{\"MD013\": {\"line_length\": 40}}");

  writeFileSync(path.join(top, "real", ".yamllint"), "extends: default\n");

  const file = path.join(lex, "a.md");
  const prev = { data: process.env.CLAUDE_PLUGIN_DATA, home: process.env.HOME };

  process.env.CLAUDE_PLUGIN_DATA = mkdtempSync(path.join(tmpdir(), "ul-data-"));
  process.env.HOME = mkdtempSync(path.join(tmpdir(), "ul-home-"));

  try {
    assert.deepEqual(buildArgv(REGISTRY.markdown.chain[1], file, lex), [file]);

    assert.equal(hasProjectYamllintConfig(lex), true);
  } finally {
    for (const [k, v] of [["CLAUDE_PLUGIN_DATA", prev.data], ["HOME", prev.home]] as const) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
});

test("REGISTRY: php chain is phpstan -> psalm, neither carries npmSpec", () => {
  assert.equal(REGISTRY.php.chain.length, 2);

  assert.equal(REGISTRY.php.chain[0].name, "phpstan");

  assert.equal(REGISTRY.php.chain[0].npmSpec, undefined);

  assert.equal(REGISTRY.php.chain[1].name, "psalm");

  assert.equal(REGISTRY.php.chain[1].npmSpec, undefined);
});

test("classifyExit: phpstan is 0-clean/else-issues (accepted ambiguity, same as go)", () => {
  assert.equal(classifyExit("phpstan", 0), "clean");

  assert.equal(classifyExit("phpstan", 1), "issues");

  assert.equal(classifyExit("phpstan", 2), "issues");
});

test("classifyExit: psalm is 0-clean/2-issues/else-skip (NOT the shared 0/1/else contract)", () => {
  assert.equal(classifyExit("psalm", 0), "clean");

  assert.equal(classifyExit("psalm", 1), "skip");

  assert.equal(classifyExit("psalm", 2), "issues");

  assert.equal(classifyExit("psalm", 3), "skip");
});

/** The PostToolUse payload resolveLintTarget reads. */
function mockResolveArgs(cwd: string, filePath: string, success = true) {
  return {
    session_id: "test-session",
    transcript_path: "/dev/null",
    cwd,
    permission_mode: "default",
    hook_event_name: "PostToolUse",
    tool_name: "Write",
    tool_input: { file_path: filePath },
    tool_response: { success },
  };
}

test("resolveLintTarget: returns the resolved absolute path for an in-cwd eligible file", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-rlt-"));

  writeFileSync(path.join(dir, "a.sh"), "echo hi\n");

  assert.equal(resolveLintTarget(mockResolveArgs(dir, "a.sh")), path.join(dir, "a.sh"));
});

test("resolveLintTarget: null when tool_response.success === false", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-rlt-"));

  writeFileSync(path.join(dir, "a.sh"), "echo hi\n");

  assert.equal(resolveLintTarget(mockResolveArgs(dir, "a.sh", false)), null);
});

test("resolveLintTarget: null for a path resolving outside cwd", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-rlt-"));

  assert.equal(resolveLintTarget(mockResolveArgs(dir, "../escape.sh")), null);
});

test("resolveLintTarget: null for an excluded path (node_modules)", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-rlt-"));
  const nm = path.join(dir, "node_modules");

  mkdirSync(nm, { recursive: true });

  writeFileSync(path.join(nm, "a.sh"), "echo hi\n");

  assert.equal(resolveLintTarget(mockResolveArgs(dir, "node_modules/a.sh")), null);
});

test("resolveLintTarget: null for an unsupported extension", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-rlt-"));

  writeFileSync(path.join(dir, "a.txt"), "hi\n");

  assert.equal(resolveLintTarget(mockResolveArgs(dir, "a.txt")), null);
});

test("resolveLintTarget: null when the file does not exist", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-rlt-"));

  assert.equal(resolveLintTarget(mockResolveArgs(dir, "gone.sh")), null);
});

test("REGISTRY: rust chain is cargo-clippy -> cargo, both manifestPath, neither carries npmSpec", () => {
  assert.equal(REGISTRY.rust.chain.length, 2);

  assert.equal(REGISTRY.rust.chain[0].name, "cargo-clippy");

  assert.deepEqual(REGISTRY.rust.chain[0].args, ["--", "-D", "warnings"]);

  assert.equal(REGISTRY.rust.chain[0].manifestPath, true);

  assert.equal(REGISTRY.rust.chain[0].npmSpec, undefined);

  assert.equal(REGISTRY.rust.chain[1].name, "cargo");

  assert.deepEqual(REGISTRY.rust.chain[1].args, ["check"]);

  assert.equal(REGISTRY.rust.chain[1].manifestPath, true);

  assert.equal(REGISTRY.rust.chain[1].npmSpec, undefined);
});

test("REGISTRY: rust chain's clippy entry is probed as cargo-clippy but spawned as cargo clippy", () => {
  const clippy = REGISTRY.rust.chain[0];

  assert.deepEqual(clippy.spawnAs, { name: "cargo", args: ["clippy"] });

  // cargo check (chain[1]) has no spawnAs -- it's already spawned under its
  // own probed name, no decoupling needed.
  assert.equal(REGISTRY.rust.chain[1].spawnAs, undefined);
});

test("resolveCargoManifest: finds Cargo.toml walking up from a nested dir", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-cargo-"));

  writeFileSync(path.join(root, "Cargo.toml"), "[package]\nname = \"x\"\n");

  const sub = path.join(root, "src", "inner");

  mkdirSync(sub, { recursive: true });

  assert.equal(resolveCargoManifest(sub, root), path.join(root, "Cargo.toml"));
});

test("resolveCargoManifest: finds Cargo.toml at cwd", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-cargo-"));

  writeFileSync(path.join(root, "Cargo.toml"), "[package]\nname = \"x\"\n");

  assert.equal(resolveCargoManifest(root, root), path.join(root, "Cargo.toml"));
});

test("resolveCargoManifest: nothing found -> null", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-cargo-"));

  assert.equal(resolveCargoManifest(dir, dir), null);
});

test("buildArgv: cargo-clippy inserts --manifest-path before the -- separator, no trailing positional", () => {
  const clippy = REGISTRY.rust.chain[0];
  const root = mkdtempSync(path.join(tmpdir(), "ul-cargo-"));

  writeFileSync(path.join(root, "Cargo.toml"), "[package]\nname = \"x\"\n");

  const sub = path.join(root, "src");

  mkdirSync(sub, { recursive: true });

  assert.deepEqual(buildArgv(clippy, path.join(sub, "main.rs"), root), ["--manifest-path", path.join(root, "Cargo.toml"), "--", "-D", "warnings"]);
});

test("buildArgv: cargo check appends --manifest-path, no trailing positional", () => {
  const cargo = REGISTRY.rust.chain[1];
  const root = mkdtempSync(path.join(tmpdir(), "ul-cargo-"));

  writeFileSync(path.join(root, "Cargo.toml"), "[package]\nname = \"x\"\n");

  assert.deepEqual(buildArgv(cargo, path.join(root, "main.rs"), root), ["check", "--manifest-path", path.join(root, "Cargo.toml")]);
});

test("buildArgv: manifestPath tool with no Cargo.toml leaves args unchanged and adds no positional", () => {
  const cargo = REGISTRY.rust.chain[1];
  const dir = mkdtempSync(path.join(tmpdir(), "ul-cargo-"));

  assert.deepEqual(buildArgv(cargo, path.join(dir, "main.rs"), dir), ["check"]);

  const clippy = REGISTRY.rust.chain[0];

  assert.deepEqual(buildArgv(clippy, path.join(dir, "main.rs"), dir), ["--", "-D", "warnings"]);
});

test("classifyExit: cargo-clippy and cargo are 0-clean/nonzero-issues/null-skip", () => {
  for (const name of ["cargo-clippy", "cargo"]) {
    assert.equal(classifyExit(name, 0), "clean");

    assert.equal(classifyExit(name, 101), "issues");

    assert.equal(classifyExit(name, 1), "issues");

    assert.equal(classifyExit(name, null), "skip");
  }
});

test("resolveLintTarget: a .rs file resolves like any other eligible extension", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-rlt-"));

  writeFileSync(path.join(dir, "main.rs"), "fn main() {}\n");

  assert.equal(resolveLintTarget(mockResolveArgs(dir, "main.rs")), path.join(dir, "main.rs"));
});

test("lintFileHandler and lintFilesHandler are exported (main/tests and the skill driver)", () => {
  assert.equal(typeof lintFileHandler, "function");

  assert.equal(typeof lintFilesHandler, "function");
});

test("REGISTRY.oxlint: one-entry alternate jsts chain with exact name, npmSpec and args", () => {
  assert.equal(REGISTRY.oxlint.chain.length, 1);

  const oxlint = REGISTRY.oxlint.chain[0];

  assert.equal(oxlint.name, "oxlint");

  assert.equal(oxlint.npmSpec, "oxlint");

  assert.deepEqual(oxlint.args, ["--no-error-on-unmatched-pattern"]);
});

/**
 * Fresh project root with an empty `sub/` dir; writes each root-relative file.
 *
 * @param files - Root-relative path -> content.
 * @returns The root and its `sub/` dir.
 */
function oxlRoot(files: Record<string, string>): { root: string; sub: string } {
  const root = mkdtempSync(path.join(tmpdir(), "ul-oxl-"));
  const sub = path.join(root, "sub");

  mkdirSync(sub, { recursive: true });

  for (const [rel, content] of Object.entries(files)) {
    writeFileSync(path.join(root, rel), content);
  }

  return { root, sub };
}

test("resolveOxlintConfig: no config anywhere -> null", () => {
  const { root, sub } = oxlRoot({});

  assert.equal(resolveOxlintConfig(sub, root), null);
});

test("resolveOxlintConfig: each oxlint config name at root is found from sub/", () => {
  for (const name of [".oxlintrc.json", ".oxlintrc.jsonc", "oxlint.config.ts"]) {
    const { root, sub } = oxlRoot({ [name]: "{}" });

    assert.equal(resolveOxlintConfig(sub, root), path.join(root, name), name);
  }
});

test("resolveOxlintConfig: eslint config at root -> null", () => {
  for (const name of ["eslint.config.mjs", ".eslintrc.json"]) {
    const { root, sub } = oxlRoot({ [name]: "{}" });

    assert.equal(resolveOxlintConfig(sub, root), null, name);
  }
});

test("resolveOxlintConfig: eslint and oxlint config in the same dir -> oxlint path (oxlint wins the tie)", () => {
  const { root, sub } = oxlRoot({ "eslint.config.mjs": "export default [];", ".oxlintrc.json": "{}" });

  assert.equal(resolveOxlintConfig(sub, root), path.join(root, ".oxlintrc.json"));
});

test("resolveOxlintConfig: nearest config wins (oxlint in sub/, eslint at root -> sub path)", () => {
  const { root, sub } = oxlRoot({ "eslint.config.js": "export default [];", "sub/.oxlintrc.json": "{}" });

  assert.equal(resolveOxlintConfig(sub, root), path.join(sub, ".oxlintrc.json"));
});

test("resolveOxlintConfig: nearest config wins (eslint in sub/, oxlint at root -> null)", () => {
  const { root, sub } = oxlRoot({ ".oxlintrc.json": "{}", "sub/eslint.config.js": "export default [];" });

  assert.equal(resolveOxlintConfig(sub, root), null);
});

test("resolveOxlintConfig: oxlint config only above cwd -> null (walk bounded at cwd)", () => {
  const { sub } = oxlRoot({ ".oxlintrc.json": "{}" });

  assert.equal(resolveOxlintConfig(sub, sub), null);
});

/**
 * Write one oxlint config into a fresh temp dir.
 *
 * @param name - Config file name.
 * @param content - File content.
 * @returns Absolute path of the written config.
 */
function oxlCfg(name: string, content: string): string {
  const p = path.join(mkdtempSync(path.join(tmpdir(), "ul-oxl-")), name);

  writeFileSync(p, content);

  return p;
}

test("oxlintConfigTypeChecks: options.typeCheck true -> true", () => {
  assert.equal(oxlintConfigTypeChecks(oxlCfg(".oxlintrc.json", "{\"options\":{\"typeAware\":true,\"typeCheck\":true}}")), true);
});

test("oxlintConfigTypeChecks: .jsonc with // and /* */ comments and trailing commas -> true", () => {
  const text = "// project oxlint config\n{\n  \"options\": {\n    \"typeAware\": true, /* tsgolint */\n    \"typeCheck\": true,\n  },\n}\n";

  assert.equal(oxlintConfigTypeChecks(oxlCfg(".oxlintrc.jsonc", text)), true);
});

test("oxlintConfigTypeChecks: typeCheck false / missing / no options / string \"true\" -> false", () => {
  for (const text of ["{\"options\":{\"typeCheck\":false}}", "{\"options\":{\"typeAware\":true}}", "{}", "{\"options\":{\"typeCheck\":\"true\"}}"]) {
    assert.equal(oxlintConfigTypeChecks(oxlCfg(".oxlintrc.json", text)), false, text);
  }
});

test("oxlintConfigTypeChecks: string values containing ',}' / ',]' survive trailing-comma removal -> true", () => {
  const text = "{\"ignorePatterns\": [\"a,}\", \"b,]\",],\n \"options\": {\"typeCheck\": true,},}";

  assert.equal(oxlintConfigTypeChecks(oxlCfg(".oxlintrc.jsonc", text)), true);
});

test("stripTrailingCommas: removes only structural trailing commas", () => {
  assert.equal(stripTrailingCommas("{\"a\": [1, 2 ,\n ], \"b\": \"x,}\\\",]\",}"), "{\"a\": [1, 2 \n ], \"b\": \"x,}\\\",]\"}");
});

test("oxlintConfigTypeChecks: malformed JSON -> false", () => {
  assert.equal(oxlintConfigTypeChecks(oxlCfg(".oxlintrc.json", "{\"options\":")), false);
});

test("oxlintConfigTypeChecks: oxlint.config.ts is never read -> false even with typeCheck: true", () => {
  assert.equal(oxlintConfigTypeChecks(oxlCfg("oxlint.config.ts", "export default { options: { typeCheck: true } };\n")), false);
});

test("oxlintConfigTypeChecks: a directory named .oxlintrc.json (EISDIR) -> false", () => {
  const p = path.join(mkdtempSync(path.join(tmpdir(), "ul-oxl-")), ".oxlintrc.json");

  mkdirSync(p);

  assert.equal(oxlintConfigTypeChecks(p), false);
});

/**
 * An Edit payload with the given structuredPatch hunks.
 *
 * @param hunks - The `structuredPatch` value.
 * @returns The payload.
 */
const editArgs = (hunks: unknown) => ({ cwd: "/p", tool_name: "Edit", tool_input: { file_path: "a.sh" }, tool_response: { success: true, structuredPatch: hunks } });

test("editRanges: replaced and added lines give the `+` run (0-based, inclusive)", () => {
  assert.deepEqual(editRanges(editArgs([{ newStart: 3, lines: [" a", "-b", "+B", "+C", " d"] }])), [[3, 4]]);
});

test("editRanges: a pure deletion gives the two lines around the deletion point", () => {
  assert.deepEqual(editRanges(editArgs([{ newStart: 3, lines: [" a", "-b", " c"] }])), [[2, 3]]);

  assert.deepEqual(editRanges(editArgs([{ newStart: 1, lines: ["-a", " b"] }])), [[0, 0]]);
});

test("editRanges: several hunks and runs each give a range; `\\ No newline` is not a line", () => {
  const hunks = [{ newStart: 1, lines: ["+x", " a", "-b", "+y", String.raw`\ No newline at end of file`] }, { newStart: 20, lines: [" c", "+z"] }];

  assert.deepEqual(editRanges(editArgs(hunks)), [[0, 0], [2, 2], [20, 20]]);

  // mid-hunk marker (old last line replaced): counting it as a line would widen and shift the range
  assert.deepEqual(editRanges(editArgs([{ newStart: 1, lines: [" a", "-b", String.raw`\ No newline at end of file`, "+B", String.raw`\ No newline at end of file`] }])), [[1, 1]]);
});

test("editRanges: Write, a missing or a malformed patch gives null (whole file)", () => {
  assert.equal(editRanges({ ...editArgs([]), tool_name: "Write" }), null);

  assert.equal(editRanges({ cwd: "/p", tool_name: "Edit", tool_input: { file_path: "a.sh" } }), null);

  assert.equal(editRanges(editArgs([{ lines: [] }])), null);
});

/** Scratch base directory for the gateFinding tests; holds a real `other.ts` (a different existing file). */
const GATE_DIR = mkdtempSync(path.join(tmpdir(), "ul-gate-"));

writeFileSync(path.join(GATE_DIR, "other.ts"), "");

/**
 * A finding as runChainLint/runTypeCheck build it.
 *
 * @param text - The tool's raw findings text.
 * @param base - Directory the tool's relative paths resolve against.
 * @returns The finding.
 */
const gf = (text: string, base: string = GATE_DIR) => ({ tool: "t", target: ".", text, base });

test("gateFinding: eslint stylish keeps only rows on edited lines; all rows missing drops header and summary (null)", () => {
  const resolved = path.join(GATE_DIR, "a.js");
  const text = `${resolved}\n  1:7  error  bad-one  r1\n  3:1  error  bad-three  r3\n\n✖ 2 problems\n`;
  const g = gateFinding(gf(text), [[0, 0]], resolved);

  assert.ok(g);

  assert.match(g.text, /bad-one/);

  assert.doesNotMatch(g.text, /bad-three/);

  assert.ok(g.text.includes(resolved));

  assert.match(g.text, /✖ 2 problems/);

  assert.equal(gateFinding(gf(text), [[5, 5]], resolved), null);
});

test("gateFinding: an oxlint block is dropped whole on a miss and kept on a hit", () => {
  const resolved = path.join(GATE_DIR, "a.ts");
  const text = "  x eslint(no-unused-vars): oxlint-marker\n   ,-[a.ts:3:7]\n 2 |\n 3 | const x = 1;\n   :       ^\n   `----\n\nFound 0 warnings and 1 error.\n";

  assert.equal(gateFinding(gf(text), [[0, 0]], resolved), null);

  const g = gateFinding(gf(text), [[2, 2]], resolved);

  assert.ok(g);

  assert.match(g.text, /oxlint-marker/);
});

test("gateFinding: tsc one-paragraph output keeps the hit diagnostic with its continuation, drops the miss", () => {
  const resolved = path.join(GATE_DIR, "a.ts");
  const text = "a.ts(1,7): error TS2322: diag-one\n  continuation-one\na.ts(9,1): error TS2322: diag-nine\n";
  const g = gateFinding(gf(text), [[0, 0]], resolved);

  assert.ok(g);

  assert.match(g.text, /diag-one/);

  assert.match(g.text, /continuation-one/);

  assert.doesNotMatch(g.text, /diag-nine/);
});

test("gateFinding: a tsc diagnostic in a different existing file is foreign and kept", () => {
  const resolved = path.join(GATE_DIR, "a.ts");
  const g = gateFinding(gf("other.ts(1,1): error TS2322: foreign-marker\n"), [[5, 5]], resolved);

  assert.ok(g);

  assert.match(g.text, /foreign-marker/);
});

test("gateFinding: checkstyle absolute path hits and misses", () => {
  const resolved = path.join(GATE_DIR, "A.java");
  const text = `Starting audit...\n[WARN] ${resolved}:3: checkstyle-marker [Rule]\nAudit done.\n`;
  const g = gateFinding(gf(text), [[2, 2]], resolved);

  assert.ok(g);

  assert.match(g.text, /checkstyle-marker/);

  assert.equal(gateFinding(gf(text), [[0, 0]], resolved), null);
});

test("gateFinding: shellcheck tty `In <file> line N:` block", () => {
  const resolved = path.join(GATE_DIR, "a.sh");
  const text = `\nIn ${resolved} line 3:\necho $1\n     ^-- SC2086 (info): shellcheck-marker\n\nFor more information:\n  https://www.shellcheck.net/wiki/SC2086 -- Double quote\n`;
  const g = gateFinding(gf(text), [[2, 2]], resolved);

  assert.ok(g);

  assert.match(g.text, /shellcheck-marker/);

  assert.equal(gateFinding(gf(text), [[0, 0]], resolved), null);
});

test("gateFinding: a shellcheck source line like `127.0.0.1:8080` is no foreign location (miss dropped)", () => {
  const resolved = path.join(GATE_DIR, "a.sh");
  const text = `\nIn ${resolved} line 3:\ncurl http://127.0.0.1:8080/$p\n                          ^-- SC2086 (info): sc-url-marker\n\nDid you mean:\ncurl http://127.0.0.1:8080/"$p"\n`;
  const sc = { ...gf(text), tool: "shellcheck" };

  assert.equal(gateFinding(sc, [[4, 4]], resolved), null);

  assert.match(gateFinding(sc, [[2, 2]], resolved)?.text ?? "", /sc-url-marker/);
});

test("gateFinding: a code-frame source line like `ok.pow(2)` is no foreign location (rustc miss dropped)", () => {
  const crate = path.join(GATE_DIR, "crate-frame");
  const rs = path.join(crate, "src", "main.rs");
  const text = "error: unused variable: `unused` frame-marker\n --> src/main.rs:4:9\n  |\n4 |     let unused = ok.pow(2);\n  |         ^^^^^^ help: prefix it\n";

  assert.equal(gateFinding(gf(text, crate), [[2, 2]], rs), null);

  assert.match(gateFinding(gf(text, crate), [[3, 3]], rs)?.text ?? "", /frame-marker/);
});

test("gateFinding: cargo `--> src/a.rs:L` against the crate directory hits", () => {
  const crate = path.join(GATE_DIR, "crate");

  mkdirSync(path.join(crate, "src"), { recursive: true });

  const resolved = path.join(crate, "src", "a.rs");
  const text = "warning: unused variable: `x` cargo-marker\n --> src/a.rs:12:5\n   |\n12 |     let x = 1;\n";
  const g = gateFinding(gf(text, crate), [[11, 11]], resolved);

  assert.ok(g);

  assert.match(g.text, /cargo-marker/);

  assert.equal(gateFinding(gf(text, crate), [[0, 0]], resolved), null);
});

test("gateFinding: a workspace-root-relative cargo path is matched by suffix (own file, so a miss drops it)", () => {
  const crate = path.join(GATE_DIR, "wscrate");

  mkdirSync(path.join(crate, "src"), { recursive: true });

  const resolved = path.join(crate, "src", "a.rs");
  const text = "warning: ws-marker\n --> wscrate/src/a.rs:3:1\n";
  const g = gateFinding(gf(text, crate), [[2, 2]], resolved);

  assert.ok(g);

  assert.match(g.text, /ws-marker/);

  assert.equal(gateFinding(gf(text, crate), [[0, 0]], resolved), null);
});

test("gateFinding: a path broken by a space in a directory name is not matched, so it is kept (fail open)", () => {
  const resolved = path.join(GATE_DIR, "my dir", "a.sh");
  const g = gateFinding(gf(`${resolved}:3:1: note: spaced-marker [SC2086]\n`), [[0, 0]], resolved);

  assert.ok(g);

  assert.match(g.text, /spaced-marker/);
});

test("gateFinding: an own-file parse error outside the range is kept (location line or preamble)", () => {
  const resolved = path.join(GATE_DIR, "a.ts");

  assert.ok(gateFinding(gf("a.ts(9,1): error TS1005: ';' expected.\n"), [[0, 0]], resolved));

  const rs = path.join(GATE_DIR, "src", "b.rs");

  assert.ok(gateFinding(gf("error: this file contains an unclosed delimiter\n --> src/b.rs:40:3\n"), [[0, 0]], rs));

  assert.equal(gateFinding(gf("a.ts(9,1): error TS2322: type-marker\n"), [[0, 0]], resolved), null);
});

test("gateFinding: eslint eqeqeq and rustc E0308 `expected` wording outside the range are not parse errors (dropped)", () => {
  const js = path.join(GATE_DIR, "a.js");

  assert.equal(gateFinding(gf(`${js}\n  3:7  error  Expected '===' and instead saw '=='  eqeqeq\n\n✖ 1 problem\n`), [[1, 1]], js), null);

  const rs = path.join(GATE_DIR, "src", "c.rs");
  const e0308 = "error[E0308]: mismatched types\n --> src/c.rs:4:20\n  |\n4 |     let x: u8 = {};\n  |            --   ^^ expected `u8`, found `()`\n";

  assert.equal(gateFinding(gf(e0308), [[2, 2]], rs), null);

  assert.ok(gateFinding(gf("error: expected `;`, found `println`\n --> src/c.rs:4:20\n"), [[2, 2]], rs));
});

test("gateFinding: text without any location is returned unchanged", () => {
  const f = gf("something went wrong\n");

  assert.equal(gateFinding(f, [[0, 0]], path.join(GATE_DIR, "a.ts")), f);
});

test("gateFinding: ranges null keeps every own-file diagnostic", () => {
  const resolved = path.join(GATE_DIR, "a.ts");
  const g = gateFinding(gf("a.ts(1,7): error TS1: diag-one\na.ts(9,1): error TS2: diag-nine\n"), null, resolved);

  assert.ok(g);

  assert.match(g.text, /diag-one/);

  assert.match(g.text, /diag-nine/);
});

test("gateFinding: only own-file misses and no foreign location gives null", () => {
  const resolved = path.join(GATE_DIR, "a.sh");

  assert.equal(gateFinding(gf("a.sh:2:1: note: x [SC1]\na.sh:4:1: note: y [SC2]\n"), [[0, 0]], resolved), null);
});

test("gateFinding: repeated lines of one path classify identically (suffix-fallback own path and real foreign x/b.ts, interleaved)", () => {
  // resolved = dir/sub/x/b.ts. `b.ts` resolves to the absent dir/b.ts and is a suffix of resolved: own (cached false).
  // `x/b.ts` resolves to the real dir/x/b.ts: foreign (cached true). Ranges cover only some own lines.
  const dir = mkdtempSync(path.join(tmpdir(), "ul-f21-"));

  mkdirSync(path.join(dir, "x"));

  writeFileSync(path.join(dir, "x", "b.ts"), "");

  const resolved = path.join(dir, "sub", "x", "b.ts");
  const lines: Array<string> = [];

  for (let i = 1; i <= 20; i++) {
    lines.push(`b.ts(${i},1): error TS2322: own-${i};`, `x/b.ts(${i},1): error TS2322: foreign-${i};`);
  }

  const text = `${lines.join("\n")}\n`;
  const g = gateFinding(gf(text, dir), [[0, 4]], resolved);

  assert.ok(g);

  const out = g.text.split("\n");

  for (let i = 1; i <= 20; i++) {
    assert.equal(out.some((l) => l.includes(`own-${i};`)), i <= 5, `own-${i}`);

    assert.ok(out.some((l) => l.includes(`foreign-${i};`)), `foreign-${i}`);
  }

  assert.deepEqual(gateFinding(gf(text, dir), [[0, 4]], resolved), g);
});

test("scopedTarget: lexical and real path of an in-cwd eligible file", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-st-"));

  writeFileSync(path.join(dir, "a.sh"), "echo hi\n");

  assert.deepEqual(scopedTarget(dir, "a.sh"), { fp: path.join(dir, "a.sh"), real: path.join(realpathSync(dir), "a.sh") });
});

test("scopedTarget: null for a symlink inside cwd pointing outside it", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-st-"));
  const dir = path.join(root, "proj");

  mkdirSync(dir);

  writeFileSync(path.join(root, "o.sh"), "echo hi\n");

  symlinkSync(path.join(root, "o.sh"), path.join(dir, "link.sh"));

  assert.equal(scopedTarget(dir, "link.sh"), null);
});

test("scopedTarget: null for a dangling symlink", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-st-"));

  symlinkSync(path.join(dir, "missing.sh"), path.join(dir, "dl.sh"));

  assert.equal(scopedTarget(dir, "dl.sh"), null);
});

test("scopedTarget: null for a file inside the scratchpad dir, kept without one", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-st-"));

  mkdirSync(path.join(dir, "s"));

  writeFileSync(path.join(dir, "s", "e.sh"), "echo hi\n");

  assert.equal(scopedTarget(dir, "s/e.sh", path.join(dir, "s")), null);

  assert.equal(scopedTarget(dir, "s/e.sh")?.fp, path.join(dir, "s", "e.sh"));
});

test("scopedTarget: a lexical scratchpad hit is null before any fs call; a sibling prefix dir and an empty scratchpad are kept", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-st-"));
  const s = path.join(dir, "s");

  mkdirSync(s);

  mkdirSync(path.join(dir, "s-x"));

  writeFileSync(path.join(dir, "a.sh"), "echo a\n");

  writeFileSync(path.join(dir, "s-x", "e.sh"), "echo hi\n");

  // real path of the link lies outside the scratchpad: only the lexical test rejects this spelling
  symlinkSync(path.join(dir, "a.sh"), path.join(s, "link.sh"));

  assert.equal(scopedTarget(dir, "s/missing.sh", s), null);

  assert.equal(scopedTarget(dir, "s/link.sh", s), null);

  assert.equal(scopedTarget(dir, "s/link.sh", s, { cwd: realpathSync(dir), scratchpad: realpathSync(s), dirs: new Map() }), null);

  assert.equal(scopedTarget(dir, "s-x/e.sh", s)?.fp, path.join(dir, "s-x", "e.sh"));

  assert.equal(scopedTarget(dir, "s/link.sh", "")?.real, path.join(realpathSync(dir), "a.sh"));

  assert.equal(scopedTarget(dir, "s/link.sh")?.real, path.join(realpathSync(dir), "a.sh"));
});

test("scopedTarget: null for cwd itself, an excluded path and an unsupported extension", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-st-"));

  mkdirSync(path.join(dir, "node_modules"));

  writeFileSync(path.join(dir, "node_modules", "a.sh"), "echo hi\n");

  writeFileSync(path.join(dir, "x.txt"), "hi\n");

  // A cwd with a lintable extension, so the `rel === ""` guard (not the extension gate) decides.
  const shdir = path.join(dir, "proj.sh");

  mkdirSync(shdir);

  assert.equal(scopedTarget(shdir, "."), null);

  assert.equal(scopedTarget(dir, "node_modules/a.sh"), null);

  assert.equal(scopedTarget(dir, "x.txt"), null);
});

test("scopedTarget: roots.dirs gives the same result as the plain call", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ul-st-"));
  const dir = path.join(root, "proj");

  mkdirSync(path.join(dir, "s"), { recursive: true });

  writeFileSync(path.join(dir, "a.sh"), "echo a\n");

  writeFileSync(path.join(root, "o.sh"), "echo o\n");

  symlinkSync(path.join(root, "o.sh"), path.join(dir, "link.sh"));

  symlinkSync(path.join(dir, "missing.sh"), path.join(dir, "dl.sh"));

  writeFileSync(path.join(dir, "s", "e.sh"), "echo e\n");

  mkdirSync(path.join(root, "out"));

  writeFileSync(path.join(root, "out", "a.sh"), "echo d\n");

  symlinkSync(path.join(root, "out"), path.join(dir, "d"));

  const dirs = new Map<string, string>();
  const cases: Array<[string, string | undefined]> = [["a.sh", undefined], ["link.sh", undefined], ["dl.sh", undefined], ["s/e.sh", path.join(dir, "s")], ["nope.sh", undefined], ["d/a.sh", undefined]];

  for (const [f, s] of cases) {
    assert.deepEqual(scopedTarget(dir, f, s, { cwd: realpathSync(dir), scratchpad: s && realpathSync(s), dirs }), scopedTarget(dir, f, s));
  }

  assert.ok(dirs.size >= 1);
});

test("resolveLintTarget: null for a file inside the payload scratchpad_dir", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ul-rlt-"));

  mkdirSync(path.join(dir, "s"));

  writeFileSync(path.join(dir, "s", "e.sh"), "echo hi\n");

  assert.equal(resolveLintTarget({ ...mockResolveArgs(dir, "s/e.sh"), scratchpad_dir: path.join(dir, "s") }), null);

  assert.equal(resolveLintTarget(mockResolveArgs(dir, "s/e.sh")), path.join(dir, "s", "e.sh"));
});

test("recordWritten: a matching digest makes fileChangedHandler skip the file (in memory); a null record lints it again", async () => {
  const e = makeEnv();

  e.recStub("shellcheck", 1);

  const fp = e.file("a.sh", "echo hi\n");
  const real = realpathSync(fp);
  const keep = { PATH: process.env.PATH, OUT: process.env.OUT, RECORD: process.env.RECORD, UNIVERSAL_LINT_SETTLE_MS: process.env.UNIVERSAL_LINT_SETTLE_MS, CLAUDE_PLUGIN_DATA: process.env.CLAUDE_PLUGIN_DATA };

  Object.assign(process.env, { PATH: `${e.bin}${path.delimiter}${keep.PATH ?? ""}`, OUT: "a.sh:1:6: note: m [SC2086]", RECORD: e.record, UNIVERSAL_LINT_SETTLE_MS: "0", CLAUDE_PLUGIN_DATA: e.data });

  try {
    // oxlint-disable-next-line quality/no-chained-type-assertions -- test double: only the engine members this test reaches are faked
    const args = { cwd: e.cwd, file_path: fp, event: "change", session_id: "rw1", hook_event_name: "FileChanged" } as unknown as Parameters<typeof fileChangedHandler>[0];

    recordWritten(real, "echo hi\n");

    assert.deepEqual(await fileChangedHandler(args), {});

    assert.deepEqual(e.lines(), []);

    recordWritten(real, null);

    assert.match(String((await fileChangedHandler(args)).hookSpecificOutput?.additionalContext), /SC2086/);

    assert.equal(e.lines().length, 1);
  } finally {
    for (const [k, v] of Object.entries(keep)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
});

test("fileChangedHandler: a call that was aborted while it waited for a git permit spawns no git", async () => {
  const e = makeEnv();

  rmSync(path.join(e.bin, "git"), { force: true }); // the harness symlinks the real git: replace it by a recording stub

  e.recStub("git", 0);

  const fp = e.file("a.sh", "echo hi\n");
  const keep = { PATH: process.env.PATH, RECORD: process.env.RECORD, UNIVERSAL_LINT_SETTLE_MS: process.env.UNIVERSAL_LINT_SETTLE_MS, CLAUDE_PLUGIN_DATA: process.env.CLAUDE_PLUGIN_DATA };

  Object.assign(process.env, { PATH: e.bin, RECORD: e.record, UNIVERSAL_LINT_SETTLE_MS: "0", CLAUDE_PLUGIN_DATA: e.data });

  const held: Array<() => void> = [];

  try {
    for (let i = 0; i < GIT_GATE_MAX; i++) {
      held.push(await admitGit());
    }

    // oxlint-disable-next-line quality/no-chained-type-assertions -- test double: only the engine members this test reaches are faked
    const args = { cwd: e.cwd, file_path: fp, event: "change", session_id: "gg1", hook_event_name: "FileChanged" } as unknown as Parameters<typeof fileChangedHandler>[0];
    const ac = new AbortController();
    const run = runInCall(ac.signal, () => fileChangedHandler(args));

    // oxlint-disable-next-line landmines/no-fixed-sleep -- the call waits for a permit on real timers; nothing observable signals that it is waiting
    await sleep(50); // the call waits for a permit

    ac.abort("deadline");

    held[0](); // the permit goes to the aborted call

    assert.deepEqual(await run, {});

    assert.deepEqual(e.lines(), [], "no git was spawned");
  } finally {
    for (const r of held.slice(1)) {
      r();
    }

    for (const [k, v] of Object.entries(keep)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
});

test("writtenContent: Write content; Edit hunks applied to originalFile (insertion, deletion, `\\ No newline`); null without them", () => {
  const edit = (originalFile: unknown, structuredPatch: unknown) => writtenContent({ tool_name: "Edit", tool_response: { originalFile, structuredPatch } } as HookInput);

  assert.equal(writtenContent({ tool_name: "Write", tool_input: { content: "x\n" } } as HookInput), "x\n");

  assert.equal(writtenContent({ tool_name: "Write", tool_input: {} } as HookInput), null);

  assert.equal(edit("a\nb\nc\nd\n", [{ oldStart: 2, oldLines: 1, lines: ["-b", "+B"] }, { oldStart: 4, oldLines: 0, lines: ["+e"] }]), "a\nB\nc\nd\ne\n");

  assert.equal(edit("a\nb\nc\n", [{ oldStart: 1, oldLines: 2, lines: [" a", "-b"] }]), "a\nc\n");

  assert.equal(edit("a\nb", [{ oldStart: 2, oldLines: 1, lines: ["-b", String.raw`\ No newline at end of file`, "+c", String.raw`\ No newline at end of file`] }]), "a\nc");

  assert.equal(edit("a\nb", [{ oldStart: 2, oldLines: 1, lines: ["-b", String.raw`\ No newline at end of file`, "+c"] }]), "a\nc\n");

  assert.equal(edit("", [{ oldStart: 0, oldLines: 0, lines: ["+x"] }]), "x\n");

  assert.equal(edit("a\n", [{ oldStart: 5, oldLines: 1, lines: ["-z"] }]), null);

  assert.equal(edit(undefined, []), null);
});

test("WATCH_LIMIT is 5000", () => {
  assert.equal(WATCH_LIMIT, 5000);
});

/**
 * A fresh directory under the OS temp dir, so configExists's per-process memo has no entry for it yet.
 *
 * @returns The new directory.
 */
const freshCeDir = (): string => mkdtempSync(path.join(tmpdir(), "ul-ce-"));

test("configExists: default (no /mnt/ gate) is plain existsSync", () => {
  const d = freshCeDir();

  writeFileSync(path.join(d, "eslint.config.js"), "");

  assert.equal(configExists(d, "eslint.config.js"), true);

  assert.equal(configExists(d, "eslint.config.mjs"), false);
});

test("configExists: forced prefilter matches case-insensitively but confirms with existsSync", () => {
  const upper = freshCeDir();

  writeFileSync(path.join(upper, "ESLINT.CONFIG.JS"), "");

  assert.equal(configExists(upper, "eslint.config.js", true), false); // listed (upper-cased), existsSync says no on ext4

  const lower = freshCeDir();

  writeFileSync(path.join(lower, "eslint.config.js"), "");

  assert.equal(configExists(lower, "eslint.config.js", true), true);
});

test("configExists: forced prefilter checks the first segment of a nested name", () => {
  const d = freshCeDir();

  mkdirSync(path.join(d, ".config"));

  writeFileSync(path.join(d, ".config", "stylelintrc.json"), "{}");

  assert.equal(configExists(d, ".config/stylelintrc.json", true), true);

  assert.equal(configExists(d, ".config/stylelintrc.yaml", true), false);
});

test("configExists: forced prefilter rejects a dangling symlink", () => {
  const d = freshCeDir();

  symlinkSync(path.join(d, "missing-target.json"), path.join(d, ".oxlintrc.json"));

  assert.equal(configExists(d, ".oxlintrc.json", true), false);
});

test("configExists: the listing is memoized per process (accepted staleness)", () => {
  const d = freshCeDir();

  assert.equal(configExists(d, "Cargo.toml", true), false); // lists d once

  writeFileSync(path.join(d, "Cargo.toml"), "");

  assert.equal(configExists(d, "Cargo.toml", true), false); // memoized listing does not see the new file

  assert.equal(configExists(d, "Cargo.toml", false), true); // existsSync does
});

test.skipIf(process.getuid?.() === 0)("configExists: unreadable (x-only) directory falls back to existsSync", () => {
  const d = freshCeDir();

  writeFileSync(path.join(d, "tsconfig.json"), "{}");

  chmodSync(d, 0o111);

  try {
    assert.equal(configExists(d, "tsconfig.json", true), true);
  } finally {
    chmodSync(d, 0o755);
  }
});

test("gateFinding: a long whitespace-free line (minified) stays linear and keeps the located hit", () => {
  const resolved = path.join(GATE_DIR, "a.js");
  const text = `a.js:1:5: error: no-eval\n${"ab.c".repeat(256 * 1024)}`; // 1 MiB single token, the dotty worst case

  assert.ok(gateFinding(gf(text), null, resolved)?.text.startsWith("a.js:1:5")); // Write path

  assert.ok(gateFinding(gf(text), [[0, 0]], resolved)?.text.startsWith("a.js:1:5")); // Edit path, hit

  assert.equal(gateFinding(gf(text), [[7, 7]], resolved), null); // Edit path, miss gated
});
