// Unit tests of the function-hooks module (src/hooks/register.ts) on claude-engine-vitest, the workspace's vitest
// stand-in for the official `claude-code/testing` kit: stubs answer fs.exists (backed by node:fs), session.cwd, env.get,
// process.run and ui.toast, and mock.clock(on).settle() waits for the detached check. The first test records the
// registration list by hand (the kit does not expose it); one test reads the built register.js.
import { createKit } from "claude-engine-vitest";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeEach, test as plainTest, vi } from "vitest";
import { CONFIG_NAMES as MOD_TEST_CONFIG_NAMES } from "../claude-tests/config-names.ts";
import { CONFIG_NAMES as PROBE_CONFIG_NAMES } from "../src/hooks/probe.ts";
import { register } from "../src/hooks/register.ts";
import { CONFIG_NAMES } from "../src/skills/dprint/config-names.ts";

const { test, mock } = createKit({ module: new URL("../src/hooks/register.ts", import.meta.url), plugin: "dprint" });

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../plugin");
const HOME = "/home/u";
const PATH_DIRS = "/p1:/p2";
const PATH_DPRINT = "/p1/dprint";
const ver = (stdout) => ({ value: { exitCode: 0, stdout, stderr: "" } });
const OK = ver("dprint 0.50.0\n");
// a deny rejects the mod's $.process.run: stands for "the program cannot start"
const DENY = { deny: "spawn ENOENT" };
const NEXT = "next-result";
const T0 = Date.UTC(2026, 10, 5, 12);
const NOT_INSTALLED_TEXT = "no dprint is installed (none on PATH, in $DPRINT_INSTALL/bin (default ~/.dprint/bin) or in the npx cache)";
const COULD_NOT_START = `${PATH_DPRINT} could not start or took over 10 s to answer --version`;

// Date is faked in every test so the 15 s toast window can be stepped past with vi.setSystemTime
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A fresh dir holding a `.git` dir: the config walk stops there, so no stray config above os.tmpdir() leaks in. */
function repo() {
  const d = mkdtempSync(path.join(tmpdir(), "dprint-notice-"));
  dirs.push(d);
  mkdirSync(path.join(d, ".git"));
  return d;
}

/** Writes the dprint config `name` into `dir` and returns `dir`. */
function withConfig(dir: string, name = "dprint.json") {
  mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  writeFileSync(path.join(dir, name), "{}");
  return dir;
}

/** The toast text the module shows for `dir`; `problem` is the part after "but". */
const toastText = (dir, problem = NOT_INSTALLED_TEXT) => `dprint: ${dir} (or a parent up to the git root) has a dprint config but ${problem}; run /dprint:dprint init`;

/** What `setup` stubs; see its comment. */
interface SetupOptions {
  /** session.cwd's initial answer: a string or a `{ deny }`; `bashIn` changes it. */
  cwd?: unknown;
  /** fs.exists' stub result for a path. */
  exists?: (p: string) => unknown;
  /** process.run's stub result for an argv. */
  run?: (argv: string[]) => unknown;
  /** HOME: `null` = unset, `{ deny }` rejects env.get. */
  home?: unknown;
  /** The env PATH (`null` = unset). */
  path?: string | null;
  /** The fake executables fs.exists reports. */
  bins?: string[];
  /** A tool's output as the engine hands it back in the chain's `{ result }`; default: the plain next result. */
  toolResult?: (e: Record<string, unknown>) => unknown;
  /** DPRINT_INSTALL (default unset). */
  install?: string;
}

/**
 * Registers every stub (before the test's first `$` call, as the kit requires) and returns what the module did.
 * `cwd`: session.cwd's initial answer, a string or a `{ deny }` (read at call time, so `bashIn` can move it);
 * `exists(path)` and `run(argv)` return a stub result; `home: null` leaves HOME unset, `home: { deny }` rejects
 * env.get; `path` is the env PATH (`null` = unset); `bins` are the fake executables fs.exists reports (every other
 * path is answered by node:fs). `cwdReads()` and `existsCalls()` count the session.cwd and fs.exists calls so far.
 */
function setup($, on, { cwd = "", exists, run = () => OK, home = HOME, path: pathVar = PATH_DIRS, bins = [PATH_DPRINT], toolResult = () => NEXT, install }: SetupOptions = {}) {
  const exist = exists ?? ((p) => ({ value: p === HOME || bins.includes(p) || existsSync(p) }));
  const toasts: { text: string; timeoutMs?: number }[] = [];
  const runs: { argv: string[]; init: Record<string, unknown> }[] = [];
  const envGets: string[] = [];
  let current: unknown = cwd;
  let cwdCount = 0;
  let existsCount = 0;
  on("fs.exists", (_$, e) => {
    existsCount++;
    return exist(e.path);
  });
  on("session.cwd", () => {
    cwdCount++;
    return typeof current === "string" ? { value: current } : current;
  });
  on("env.get", (_$, e) => {
    envGets.push(e.name);
    if (typeof home === "object" && home) return home;
    const value = e.name === "HOME" ? (home ?? undefined) : e.name === "PATH" ? (pathVar ?? undefined) : e.name === "DPRINT_INSTALL" ? install : undefined;
    return { value };
  });
  on("process.run", (_$, e) => {
    runs.push({ argv: [...e.argv], init: { ...e.init } });
    return run(e.argv);
  });
  on("ui.toast", (_$, e) => {
    toasts.push({ ...e });
    return { value: undefined };
  });
  on("session.start", () => NEXT);
  on("tool.call", (_$, e) => ({ result: toolResult(e) }));
  const clock = mock.clock(on);
  /** Fires `event` as Claude Code, waits until the detached check has settled, resolves to the event's result. */
  const fire = async (event, e = {}) => {
    const [ns, name] = event.split(".");
    const r = await $[ns][name](e);
    await clock.settle();
    return r;
  };
  /** A Bash call that leaves the session in `dir` (session.cwd answers it from now on); resolves to the call's result. */
  const bashIn = (dir: unknown) => {
    current = dir;
    return fire("tool.call", { tool: "Bash", command: "cd somewhere" });
  };
  return { fire, bashIn, clock, toasts, runs, envGets, cwdReads: () => cwdCount, existsCalls: () => existsCount };
}

plainTest("registers exactly session.start and tool.call for Bash, EnterWorktree and ExitWorktree", () => {
  const out: { event: string; matcher: unknown; hook: unknown }[] = [];
  register((event: string, a: unknown, b?: unknown) => {
    out.push(b === undefined ? { event, matcher: undefined, hook: a } : { event, matcher: a, hook: b });
  });
  assert.deepEqual(
    out.map(({ event, matcher }) => ({ event, matcher })),
    [
      { event: "session.start", matcher: undefined },
      { event: "tool.call", matcher: { tool: "Bash" } },
      { event: "tool.call", matcher: { tool: "EnterWorktree" } },
      { event: "tool.call", matcher: { tool: "ExitWorktree" } },
    ],
  );
  for (const h of out) assert.equal(typeof h.hook, "function");
});

test("a config in an ancestor below the git root counts; above the git root it does not; a worktree is its own root", async ($, on) => {
  const outer = withConfig(repo()); // above the repo root: must not count
  const root = path.join(outer, "repo");
  mkdirSync(path.join(root, ".git"), { recursive: true });
  const sub = path.join(root, "pkg");
  const sub2 = path.join(root, "pkg2");
  mkdirSync(sub);
  mkdirSync(sub2);
  const wt = path.join(root, "wt");
  mkdirSync(path.join(wt, "src"), { recursive: true });
  writeFileSync(path.join(wt, ".git"), "gitdir: elsewhere\n");
  const { bashIn, runs, toasts } = setup($, on, { run: () => DENY });
  await bashIn(sub);
  assert.deepEqual(runs, [], "config above the git root -> not probed");
  assert.equal(toasts.length, 0);
  withConfig(root); // at the repo root: counts for pkg2
  await bashIn(sub2);
  assert.equal(runs.length, 1, "config in an ancestor -> probed (the one pick)");
  assert.deepEqual(toasts.map((t) => t.text), [toastText(sub2, COULD_NOT_START)]);
  // the failed probe is cached and the toast window is over, so a found config would toast again: no new toast
  // proves the walk stopped at wt
  vi.setSystemTime(T0 + 16_000);
  await bashIn(path.join(wt, "src"));
  assert.equal(toasts.length, 1, "a worktree (.git file) is its own root");
});

test("one toast per 15 s across hooks and dirs (the cause is machine-wide), the next one after 15 s", async ($, on) => {
  const dir = withConfig(repo());
  const other = withConfig(repo());
  const third = withConfig(repo());
  const { fire, bashIn, toasts } = setup($, on, { cwd: dir, run: () => DENY });
  await fire("tool.call", { tool: "EnterWorktree" });
  await bashIn(dir); // already checked by EnterWorktree: no-op
  // other is recorded as handled during the window and not re-checked later (accepted: the cause was just toasted)
  await bashIn(other);
  assert.equal(toasts.length, 1);
  vi.setSystemTime(T0 + 16_000);
  await bashIn(third);
  assert.deepEqual(toasts.map((t) => t.text), [toastText(dir, COULD_NOT_START), toastText(third, COULD_NOT_START)]);
});

test("worktree tools check the dir their result names; Bash checks the session cwd", async ($, on) => {
  const stale = withConfig(repo()); // the session cwd: has a config, must never be the dir checked
  const bare = repo();
  const restored = withConfig(repo());
  const moved = withConfig(repo());
  const { fire, bashIn, runs, toasts } = setup($, on, { cwd: stale, run: () => DENY });
  await fire("tool.call", { tool: "EnterWorktree", tool_response: { worktreePath: bare } });
  assert.deepEqual(runs, []);
  assert.equal(toasts.length, 0);
  await fire("tool.call", { tool: "ExitWorktree", tool_response: { restoredCwd: restored } });
  assert.deepEqual(toasts.map((t) => t.text), [toastText(restored, COULD_NOT_START)]);
  await bashIn(bare);
  assert.deepEqual(await bashIn({ deny: "boom" }), { result: NEXT }, "a refused session.cwd leaves the Bash result unchanged");
  assert.equal(runs.length, 1);
  assert.equal(toasts.length, 1);
  vi.setSystemTime(T0 + 16_000); // past the toast window
  await bashIn(moved);
  assert.deepEqual(toasts.map((t) => t.text), [toastText(restored, COULD_NOT_START), toastText(moved, COULD_NOT_START)]);
});

test("a failed probe is cached for 30 s (the new dir still gets its toast), then re-probed", async ($, on) => {
  const a = withConfig(repo());
  const b = withConfig(repo());
  const c = withConfig(repo());
  let result: unknown = DENY;
  const { bashIn, runs, toasts } = setup($, on, { run: () => result });
  await bashIn(a);
  assert.equal(runs.length, 1);
  vi.setSystemTime(T0 + 16_000);
  await bashIn(b);
  assert.equal(runs.length, 1, "within 30 s: no re-probe");
  assert.deepEqual(toasts.map((t) => t.text), [toastText(a, COULD_NOT_START), toastText(b, COULD_NOT_START)]);
  vi.setSystemTime(T0 + 31_000);
  result = OK;
  await bashIn(c);
  assert.equal(runs.length, 2, "after 31 s: re-probed, the PATH dprint runs");
  assert.equal(toasts.length, 2);
});

test("a rejecting env.get is cached as a failed probe for 30 s, then re-probed; no toast", async ($, on) => {
  const a = withConfig(repo());
  const b = withConfig(repo());
  const c = withConfig(repo());
  const { bashIn, runs, toasts, envGets } = setup($, on, { home: { deny: "boom" }, run: () => DENY });
  await bashIn(a);
  assert.equal(envGets.length, 3, "HOME, PATH and DPRINT_INSTALL are read together and both reject before any probe");
  vi.setSystemTime(T0 + 10_000);
  await bashIn(b);
  assert.equal(envGets.length, 3, "within 30 s: no re-probe");
  vi.setSystemTime(T0 + 31_000);
  await bashIn(c);
  assert.equal(envGets.length, 6, "after 31 s: re-probed");
  assert.deepEqual(runs, []);
  assert.equal(toasts.length, 0);
});

test("same dir after the toast window is not re-checked, another dir is", async ($, on) => {
  const a = withConfig(repo());
  const b = withConfig(repo());
  const { bashIn, toasts, existsCalls } = setup($, on, { run: () => DENY });
  await bashIn(a);
  assert.deepEqual(toasts.map((t) => t.text), [toastText(a, COULD_NOT_START)]);
  vi.setSystemTime(T0 + 16_000);
  const before = existsCalls();
  await bashIn(a);
  assert.equal(existsCalls(), before, "same dir: no walk");
  assert.equal(toasts.length, 1);
  await bashIn(b);
  assert.deepEqual(toasts.map((t) => t.text), [toastText(a, COULD_NOT_START), toastText(b, COULD_NOT_START)]);
});

plainTest("the config names copied into claude-tests/ equal the shared CONFIG_NAMES", () => {
  assert.deepEqual(MOD_TEST_CONFIG_NAMES, [...CONFIG_NAMES]);
});

plainTest("the module's own config names equal the shared CONFIG_NAMES", () => {
  assert.deepEqual([...PROBE_CONFIG_NAMES], [...CONFIG_NAMES]);
});

plainTest("the probe constants, MIN_VERSION and version regex equal the shared sources'", () => {
  const read = (f) => readFileSync(path.join(PLUGIN, "..", "src", f), "utf8");
  const notice = read("hooks/probe.ts");
  const find = read("skills/dprint/find-dprint.ts");
  const check = read("skills/dprint/check-dprint.ts");
  const num = (src, name) => new RegExp(`const ${name} = ([\\d_]+);`).exec(src)?.[1];
  assert.ok(num(find, "NPX_PROBE_TIMEOUT_MS"));
  assert.equal(num(notice, "PROBE_TIMEOUT_MS"), num(find, "NPX_PROBE_TIMEOUT_MS"));
  assert.ok(num(find, "NPX_RETRY_MS"));
  assert.equal(num(notice, "PROBE_RETRY_MS"), num(find, "NPX_RETRY_MS"));
  const min = (src) => /^(?:export )?const MIN_VERSION = "([0-9.]+)";$/m.exec(src)?.[1];
  assert.ok(min(check));
  assert.equal(min(notice), min(check));
  const versionRe = "/^dprint (\\d+)\\.(\\d+)\\.(\\d+)(-\\S+)?/";
  assert.ok(check.includes(versionRe) && notice.includes(versionRe), "version regex");
  assert.ok(find.includes("[\"--yes\", \"dprint\"]") && notice.includes("[\"npx\", \"--no\", \"--prefer-offline\", \"--\", \"dprint\", \"--version\"]"), "npx argv (notice never downloads)");
  assert.ok(find.includes("join(homedir(), \".dprint\")") && notice.includes("${home}/.dprint/bin/dprint") && find.includes("process.env.DPRINT_INSTALL") && notice.includes("DPRINT_INSTALL"), "home path");
});

plainTest("the built register.js is one self-contained module that keeps the names Claude Code's static check needs", () => {
  const built = readFileSync(path.join(PLUGIN, "hooks/register.js"), "utf8");
  assert.doesNotMatch(built, /(?:^|[;}\s])import\s*[{*"'`(]/, "no import of any kind");
  assert.ok(!built.startsWith("#!"));
  assert.match(built, /\bregister\b/);
  assert.match(built, /\$\.fs\.exists\(/);
  assert.match(built, /\$\.ui\.toast\(/);
  assert.match(built, /\$\.session\.cwd\(\)/);
  assert.match(built, /\$\.process\.run\(/);
  assert.match(built, /\$\.env\.get\(["'`]HOME["'`]\)/);
  assert.match(built, /\$\.env\.get\(["'`]PATH["'`]\)/);
  for (const gone of ["hooks/register.mjs", "hooks/lib.mjs", "shared"]) assert.ok(!existsSync(path.join(PLUGIN, gone)), gone);
});

test("worktree tool output in the engine's { result } shape: ExitWorktree checks restoredCwd, never the worktree it left", async ($, on) => {
  const left = withConfig(repo()); // ExitWorktree's output also names the worktree just left
  const restored = withConfig(repo());
  const entered = withConfig(repo());
  const { fire, toasts } = setup($, on, {
    cwd: "",
    run: () => DENY,
    toolResult: (e) => (e.tool === "ExitWorktree" ? { worktreePath: left, restoredCwd: restored } : { worktreePath: entered }),
  });
  await fire("tool.call", { tool: "ExitWorktree" });
  assert.deepEqual(toasts.map((t) => t.text), [toastText(restored, COULD_NOT_START)]);
  vi.setSystemTime(T0 + 16_000);
  await fire("tool.call", { tool: "EnterWorktree" });
  assert.deepEqual(toasts.map((t) => t.text), [toastText(restored, COULD_NOT_START), toastText(entered, COULD_NOT_START)]);
});
