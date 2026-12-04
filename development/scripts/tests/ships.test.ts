// Every state of .github/scripts/ships.sh (the release rule) and the helpers changed-plugins.sh, ships-notice.sh and
// test-set.sh: one throwaway git repo, one commit per case on top of a shared base, the script run in that checkout
// as release.yml and pr.yml run it.
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, test } from "vitest";

const SHIPS = fileURLToPath(new URL("../../../.github/scripts/ships.sh", import.meta.url));
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const tmp = mkdtempSync(path.join(os.tmpdir(), "ships-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/**
 * The real wiki log's repo path, built from parts on purpose: test-set.sh searches every file under a package's tests/
 * folder for the literal path of a changed docs page, so a literal here would make this file a reader of the real log.
 * Every other *.md path in this file is a fixture path that does not exist in the repo.
 */
const LOG = ["development", "wiki", "log.md"].join("/");

// the caller's git state (a hook's GIT_DIR, user or system config) must not reach the throwaway repo
const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
env.GIT_CONFIG_NOSYSTEM = "1";
env.GIT_CONFIG_GLOBAL = "/dev/null";

function git(...args: string[]): string {
  const r = spawnSync("git", args, { cwd: tmp, env, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

function write(file: string, content: string): void {
  const f = path.join(tmp, file);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, content);
}

const pkg = (name: string, extra: Record<string, unknown> = {}): string => `${JSON.stringify({ name, version: "1.0.0", scripts: { test: "vitest run" }, claudePlugin: {}, ...extra }, null, 2)}\n`;

let base = "";

beforeAll(() => {
  git("init", "-q");
  git("config", "user.name", "test");
  git("config", "user.email", "test@example.com");
  git("config", "commit.gpgsign", "false");
  write("p/package.json", pkg("p"));
  write("p/src/a.ts", "export const a = 1;\n");
  write("p/tsdown.config.ts", "export default {};\n");
  write("p/tests/a.test.ts", "// test\n");
  write("p/plugin/x.mjs", "export{};\n");
  write("q/package.json", pkg("q"));
  write("q/tsdown.config.ts", "export default { alias: { \"@shared\": \"../development/shared/src\" } };\n");
  write("development/shared/src/s.ts", "export const s = 1;\n");
  write("development/wiki/fixture-old.md", "x\n"); // the rename case
  write(LOG, "## [2026-01-01] ingest | first\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  base = git("rev-parse", "HEAD");
});

/** Commits `files` (null deletes) on top of the base; HEAD is that commit afterwards. */
function change(files: Record<string, string | null>): void {
  git("checkout", "-q", "--detach", base);
  for (const [file, content] of Object.entries(files)) {
    if (content === null) git("rm", "-q", file);
    else write(file, content);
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
  change({ "p/tests/a.test.ts": "// changed\n" });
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
  change({ "p/src/a.ts": "export const a = 3;\n" }); // merged without a bump (Dependabot)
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

/** Runs a helper script of .github/scripts in the throwaway repo. */
function helper(script: string, ...args: string[]): SpawnSyncReturns<string> {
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

/** Runs test-set.sh from `from` to HEAD in the throwaway repo. */
function testSet(from = base): SpawnSyncReturns<string> {
  return helper("test-set.sh", from, "HEAD");
}

/**
 * Asserts the script's stdout, a zero status and no stderr for the change that is checked out.
 * @param stdout - the exact expected stdout
 */
function expectSet(stdout: string): void {
  const r = testSet();
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
  assert.equal(r.stdout, stdout);
}

/** The `packages:` list of pnpm-workspace.yaml that test-set.sh's pkg_dir has to mirror. */
const WORKSPACE_GLOBS = ["*", "development/vitest/*", "development/scripts", "development/shared"];

test("test-set.sh: docs paths that no test names add nothing and exit 0 (git grep status 1 is no error)", () => {
  change({ "development/wiki/fixture-note.md": "x\n", ".claude/rules/fixture.md": "x\n", "NOTES.md": "x\n" });
  expectSet("");
});

test("test-set.sh: a package whose tests name the changed docs path is added", () => {
  change({
    "q/tests/r.test.ts": "readFileSync(\"development/wiki/fixture-page.md\")\n",
    "development/wiki/fixture-page.md": "x\n",
  });
  expectSet("q\n");
});

test("test-set.sh: a reader under a nested tests/ folder resolves to its owning package", () => {
  change({
    "q/assets/tests/x.test.ts": "readFileSync(\"development/wiki/fixture-nested.md\")\n",
    "development/wiki/fixture-nested.md": "x\n",
  });
  expectSet("q\n");
});

test("test-set.sh: a renamed docs page is looked up under its old path too", () => {
  change({
    "q/tests/r.test.ts": "readFileSync(\"development/wiki/fixture-old.md\")\n",
    "development/wiki/fixture-old.md": null,
    "development/wiki/fixture-new.md": "x\n",
  });
  expectSet("q\n");
});

test("test-set.sh: a wiki-only change under plugins/<plugin>/ adds exactly that plugin", () => {
  change({
    "taskflow/package.json": pkg("taskflow"),
    "development/wiki/plugins/taskflow/design/x.md": "x\n",
    [LOG]: "## [2026-01-01] ingest | first\n## [2026-01-02] ingest | second\n",
  });
  expectSet("taskflow\n");
});

test("test-set.sh: a log append is not looked up, an edited or removed log line is", () => {
  const reader = { "q/tests/r.test.ts": `readFileSync("${LOG}")\n` };
  change({ ...reader, "p/src/a.ts": "export const a = 5;\n", [LOG]: "## [2026-01-01] ingest | first\n## [2026-01-02] ingest | second\n" });
  expectSet("");
  change({ ...reader, [LOG]: "## [2026-01-01] ingest | edited\n" });
  expectSet("q\n");
  change({ ...reader, [LOG]: "" });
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
    "q/tests/x.test.ts": "// t\n",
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

test("test-set.sh: the wiki section of a former plugin (no package) adds nothing and exits 0", () => {
  change({ "development/wiki/plugins/fixture-gone/design/x.md": "x\n" });
  expectSet("");
});

test("test-set.sh: a page directly under the plugins folder adds nothing and exits 0", () => {
  change({ "development/wiki/plugins/fixture-index.md": "x\n" });
  expectSet("");
});

test("test-set.sh: pkg_dir recognises exactly the packages: list of pnpm-workspace.yaml", () => {
  const yaml = readFileSync(fileURLToPath(new URL("../../../pnpm-workspace.yaml", import.meta.url)), "utf8");
  const [block] = yaml.split(/\n\s*\n/); // the packages: list ends at the first blank line
  const globs = block.split("\n").flatMap((line) => {
    const m = /^\s*-\s*"([^"]+)"\s*$/.exec(line);
    return m ? [m[1]] : [];
  });
  assert.deepEqual(globs, WORKSPACE_GLOBS, "pnpm-workspace.yaml packages: changed; update pkg_dir in .github/scripts/test-set.sh and WORKSPACE_GLOBS in this test");
  // (b) every glob is recognised: a package.json plus a non-md file there must classify as a package (a miss would print ALL)
  for (const glob of globs) {
    const dir = glob.replace("*", "fixture-ws");
    change({ [`${dir}/package.json`]: pkg("ws"), [`${dir}/x.json`]: "{}\n" });
    expectSet("");
  }
  // (c) negative probes, each a fresh commit on the plain base (change() checks out the base first, so no
  // fixture-ws/package.json exists in the second probe): dirs the patterns do not cover are no packages although
  // they hold a package.json
  change({ "development/fixture-other/package.json": pkg("ws"), "development/fixture-other/x.json": "{}\n" });
  expectSet("ALL\n");
  change({ "fixture-ws/deeper/package.json": pkg("ws"), "fixture-ws/deeper/x.json": "{}\n" });
  expectSet("ALL\n");
});
