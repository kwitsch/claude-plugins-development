import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import type { SpawnSyncReturns } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, test } from "vitest";

const SHIPS = fileURLToPath(new URL("../../../.github/scripts/ships.sh", import.meta.url));
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const tmp = mkdtempSync(path.join(os.tmpdir(), "ships-"));

afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));

env.GIT_CONFIG_NOSYSTEM = "1";
env.GIT_CONFIG_GLOBAL = "/dev/null";

function git(...args: Array<string>): string {
  const r = spawnSync("git", args, { cwd: tmp, env, encoding: "utf8" });

  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);

  return r.stdout.trim();
}

function write(file: string, content: string): void {
  const f = path.join(tmp, file);

  mkdirSync(path.dirname(f), { recursive: true });

  writeFileSync(f, content);
}

type PkgExtra = { description?: string; version?: string; scripts?: Record<string, string>; devDependencies?: Record<string, string> };

const pkg = (name: string, extra: PkgExtra = {}): string => `${JSON.stringify({ name, version: "1.0.0", scripts: { test: "vitest run" }, claudePlugin: {}, ...extra }, null, 2)}\n`;

let base = "";

beforeAll(() => {
  git("init", "-q");

  git("config", "user.name", "test");

  git("config", "user.email", "test@example.com");

  git("config", "commit.gpgsign", "false");

  write("p/package.json", pkg("p"));

  write("p/src/a.ts", "export const a = 1;\n");

  write("p/tsdown.config.ts", "export default {};\n");

  write("p/test/a.test.ts", "// test\n");

  write("p/plugin/x.mjs", "export{};\n");

  write("q/package.json", pkg("q"));

  write("q/tsdown.config.ts", "export default { alias: { \"@shared\": \"../development/shared/src\" } };\n");

  write("development/shared/src/s.ts", "export const s = 1;\n");

  write("docs/fixture-old.md", "x\n");

  git("add", "-A");

  git("commit", "-q", "-m", "base");

  base = git("rev-parse", "HEAD");
});

function change(files: Record<string, string | null>): void {
  git("checkout", "-q", "--detach", base);

  for (const [file, content] of Object.entries(files)) {
    if (content === null) {
      git("rm", "-q", file);
    } else {
      write(file, content);
    }
  }

  git("add", "-A");

  git("commit", "-q", "-m", "case");
}

function ships(dir: string, from: string, to = "HEAD"): SpawnSyncReturns<string> {
  return spawnSync("bash", [SHIPS, dir, from, to], { cwd: tmp, env, encoding: "utf8" });
}

function expectState(dir: string, state: string, from = base): void {
  const r = ships(dir, from);

  assert.equal(r.stderr, "");

  assert.equal(r.status, 0);

  assert.equal(r.stdout, `${state}\n`);
}

test("a test file only -> none", () => {
  change({ "p/test/a.test.ts": "// changed\n" });

  expectState("p", "none");
});

test("a test file beside its module in src/ only -> none", () => {
  change({ "p/src/a.test.ts": "export {};\n" });

  expectState("p", "none");
});

test("deleting plugin/ (git-ignored build output) -> none", () => {
  change({ "p/plugin/x.mjs": null });

  expectState("p", "none");
});

test("scripts.test only -> none", () => {
  change({ "p/package.json": pkg("p", { scripts: { test: "vitest run --reporter dot" } }) });

  expectState("p", "none");
});

test("src/ only -> content", () => {
  change({ "p/src/a.ts": "export const a = 2;\n" });

  expectState("p", "content");
});

test("description only -> content", () => {
  change({ "p/package.json": pkg("p", { description: "changed" }) });

  expectState("p", "content");
});

test("devDependencies only -> content", () => {
  change({ "p/package.json": pkg("p", { devDependencies: { tsdown: "0.23.8" } }) });

  expectState("p", "content");
});

test("an added assets/ file -> content", () => {
  change({ "p/assets/README.md": "# p\n" });

  expectState("p", "content");
});

test("version only -> version", () => {
  change({ "p/package.json": pkg("p", { version: "1.0.1" }) });

  expectState("p", "version");
});

test("src/ and version -> ship", () => {
  change({ "p/src/a.ts": "export const a = 2;\n", "p/package.json": pkg("p", { version: "1.0.1" }) });

  expectState("p", "ship");
});

test("a new plugin dir with package.json and src/ -> ship", () => {
  change({ "n/package.json": pkg("n"), "n/src/a.ts": "export const a = 1;\n" });

  expectState("n", "ship");
});

test("shared source and the version of an @shared consumer -> ship", () => {
  change({ "development/shared/src/s.ts": "export const s = 2;\n", "q/package.json": pkg("q", { version: "1.0.1" }) });

  expectState("q", "ship");
});

test("shared source and the version of a plugin without @shared -> version", () => {
  change({ "development/shared/src/s.ts": "export const s = 2;\n", "p/package.json": pkg("p", { version: "1.0.1" }) });

  expectState("p", "version");
});

test("the empty tree as <from> (release.yml's first-push fallback) -> ship", () => {
  git("checkout", "-q", "--detach", base);

  expectState("p", "ship", EMPTY_TREE);
});

test("an unknown <from> revision -> non-zero exit", () => {
  git("checkout", "-q", "--detach", base);

  assert.notEqual(ships("p", "no-such-revision").status, 0);
});

test("an unknown <to> revision -> non-zero exit", () => {
  git("checkout", "-q", "--detach", base);

  assert.notEqual(ships("p", base, "no-such-revision").status, 0);
});

test("a version-only bump ships the inputs that changed since the previous release (a change merged without a bump)", () => {
  git("tag", "-f", "p-1.0.0", base);

  change({ "p/src/a.ts": "export const a = 3;\n" });

  const unshipped = git("rev-parse", "HEAD");

  write("p/package.json", pkg("p", { version: "1.0.1" }));

  git("add", "-A");

  git("commit", "-q", "-m", "bump only");

  expectState("p", "ship", unshipped);
});

test("a version-only bump with no input change since the previous release stays version", () => {
  git("tag", "-f", "p-1.0.0", base);

  change({ "p/package.json": pkg("p", { version: "1.0.1" }) });

  expectState("p", "version", base);
});

function helper(script: string, ...args: Array<string>): SpawnSyncReturns<string> {
  return spawnSync("bash", [fileURLToPath(new URL(`../../../.github/scripts/${script}`, import.meta.url)), ...args], { cwd: tmp, env, encoding: "utf8" });
}

test("changed-plugins.sh lists the changed plugin dirs, not other dirs", () => {
  change({ "p/src/a.ts": "export const a = 4;\n", "development/other.txt": "x\n" });

  assert.equal(helper("changed-plugins.sh", base, "HEAD").stdout, "p\n");
});

test("changed-plugins.sh adds every @shared plugin when development/shared/src/ changed", () => {
  change({ "development/shared/src/s.ts": "export const s = 5;\n" });

  assert.equal(helper("changed-plugins.sh", base, "HEAD").stdout, "q\n");
});

test("ships-notice.sh prints one annotation per state and rejects another one", () => {
  for (const [state, level] of [["none", "notice"], ["version", "warning"], ["content", "notice"]]) {
    assert.match(helper("ships-notice.sh", "p", state).stdout, new RegExp(`^::${level}::p: `));
  }

  assert.notEqual(helper("ships-notice.sh", "p", "ship").status, 0);
});

function testSet(from = base): SpawnSyncReturns<string> {
  return helper("test-set.sh", from, "HEAD");
}

function expectSet(stdout: string): void {
  const r = testSet();

  assert.equal(r.stderr, "");

  assert.equal(r.status, 0);

  assert.equal(r.stdout, stdout);
}

const WORKSPACE_GLOBS = ["*", "development/vitest/*", "development/scripts", "development/shared"];

test("test-set.sh: docs paths that no test names add nothing and exit 0 (git grep status 1 is no error)", () => {
  change({ "docs/fixture-note.md": "x\n", ".claude/rules/fixture.md": "x\n", "NOTES.md": "x\n" });

  expectSet("");
});

test("test-set.sh: a package whose tests name the changed docs path is added", () => {
  change({
    "q/test/r.test.ts": "readFileSync(\"docs/fixture-page.md\")\n",
    "docs/fixture-page.md": "x\n",
  });

  expectSet("q\n");
});

test("test-set.sh: a reader under a nested test/ folder resolves to its owning package", () => {
  change({
    "q/assets/test/x.test.ts": "readFileSync(\"docs/fixture-nested.md\")\n",
    "docs/fixture-nested.md": "x\n",
  });

  expectSet("q\n");
});

test("test-set.sh: a renamed docs page is looked up under its old path too", () => {
  change({
    "q/test/r.test.ts": "readFileSync(\"docs/fixture-old.md\")\n",
    "docs/fixture-old.md": null,
    "docs/fixture-new.md": "x\n",
  });

  expectSet("q\n");
});

test("test-set.sh: a changed file outside the packages that is no *.md or LICENSE means ALL", () => {
  for (
    const f of [
      "tsconfig.json",
      "oxlint.config.ts",
      "package.json",
      "pnpm-lock.yaml",
      ".gitignore",
      ".github/scripts/ships.sh",
      ".github/x.md",
      ".claude/settings.json",
      ".claude/skills/fixture/run.ts",
      "docs/unlisted.json",
    ]
  ) {
    change({ [f]: "x\n" });

    expectSet("ALL\n");
  }
});

test("test-set.sh: package files are pnpm's, the script adds nothing", () => {
  change({
    "p/tsconfig.json": "{}\n",
    "p/package.json": pkg("p", { description: "d" }),
    "q/test/x.test.ts": "// t\n",
    "development/vitest/e/package.json": pkg("e"),
    "development/vitest/e/src/x.ts": "export {};\n",
  });

  expectSet("");
});

test("test-set.sh fails closed on an unknown <from>: non-zero exit, empty stdout", () => {
  git("checkout", "-q", "--detach", base);

  const r = testSet("no-such-ref");

  assert.notEqual(r.status, 0);

  assert.equal(r.stdout, "");
});

test("test-set.sh: pkg_dir recognises exactly the packages: list of pnpm-workspace.yaml", () => {
  const yaml = readFileSync(fileURLToPath(new URL("../../../pnpm-workspace.yaml", import.meta.url)), "utf8");
  const [block] = yaml.split(/\n\s*\n/);

  const globs = block.split("\n").flatMap((line) => {
    const m = /^\s*-\s*"([^"]+)"\s*$/.exec(line);

    return m ? [m[1]] : [];
  });

  assert.deepEqual(globs, WORKSPACE_GLOBS, "pnpm-workspace.yaml packages: changed; update pkg_dir in .github/scripts/test-set.sh and WORKSPACE_GLOBS in this test");

  for (const glob of globs) {
    const dir = glob.replace("*", "fixture-ws");

    change({ [`${dir}/package.json`]: pkg("ws"), [`${dir}/x.json`]: "{}\n" });

    expectSet("");
  }

  change({ "development/fixture-other/package.json": pkg("ws"), "development/fixture-other/x.json": "{}\n" });

  expectSet("ALL\n");

  change({ "fixture-ws/deeper/package.json": pkg("ws"), "fixture-ws/deeper/x.json": "{}\n" });

  expectSet("ALL\n");
});
