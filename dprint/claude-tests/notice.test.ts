// Mod tests of the dprint notice hook (src/hooks/register.ts) on the vitest plugin (vitest.config.ts) and, unchanged, under
// `claude plugin test` on the built plugin: stubs answer fs.exists (an in-memory file tree), session.cwd, env.get,
// process.run and ui.toast, and mock.clock(on).settle() waits for the detached check; the toast and retry windows are
// stepped with clock.advance (the mod reads $.clock.now(), which mock.clock moves).
import { expect, mock, test } from "claude-code/testing";
import type { TestApi } from "claude-code/testing";
import { CONFIG_NAMES } from "./config-names.js";

/** The test's `on`, taken from the kit's own types. */
type On = Parameters<typeof mock.clock>[0];

const HOME = "/home/u";
const HOME_DPRINT = `${HOME}/.dprint/bin/dprint`;
const PATH_DIRS = "/p1:/p2";
const PATH_DPRINT = "/p1/dprint";
const PATH_ARGV = [PATH_DPRINT, "--version"];
const NPX_ARGV = ["npx", "--no", "--prefer-offline", "--", "dprint", "--version"];
const PROBE_INIT = { cwd: HOME, timeoutMs: 10_000 };
const ver = (stdout) => ({ value: { exitCode: 0, stdout, stderr: "" } });
const OK = ver("dprint 0.50.0\n");
const EXIT_1 = { value: { exitCode: 1, stdout: "", stderr: "" } };
const NOT_DPRINT = ver("not dprint\n");
// a deny rejects the mod's $.process.run: stands for "the program cannot start"
const DENY = { deny: "spawn ENOENT" };
const NEXT = "next-result";
/** The `session.start` result of the stub beneath the mod. */
const START_NEXT = { cwd: "/start" };
/** The `session.start` input. */
const START = { source: "startup", cwd: "/start", surface: "terminal", isInteractive: true };
const NOT_INSTALLED_TEXT = "no dprint is installed (none on PATH, in $DPRINT_INSTALL/bin (default ~/.dprint/bin) or in the npx cache)";
const COULD_NOT_START = `${PATH_DPRINT} could not start or took over 10 s to answer --version`;

/** The files of the fake file system `fs.exists` answers from. */
const files = new Set<string>();
/** Counter for unique directory names. */
let dirCount = 0;

/** A fresh fake dir holding a `.git`: the config walk stops there. */
function repo() {
  const d = `/v/repo${dirCount++}`;

  files.add(`${d}/.git`);

  return d;
}

/** Adds the dprint config `name` to the fake dir `dir` and returns `dir`. */
function withConfig(dir: string, name = "dprint.json") {
  files.add(`${dir}/${name}`);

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
  run?: (argv: Array<string>) => unknown;
  /** HOME: `null` = unset, `{ deny }` rejects env.get. */
  home?: unknown;
  /** The env PATH (`null` = unset). */
  path?: string | null;
  /** The fake executables fs.exists reports. */
  bins?: Array<string>;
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
function setup($: TestApi, on: On, { cwd = "", exists, run = () => OK, home = HOME, path: pathVar = PATH_DIRS, bins = [PATH_DPRINT], toolResult = () => NEXT, install }: SetupOptions = {}) {
  const exist = exists ?? ((p) => ({ value: p === HOME || bins.includes(p) || files.has(p) }));
  const toasts: Array<{ text: string; timeoutMs?: number }> = [];
  const runs: Array<{ argv: Array<string>; init: Record<string, unknown> }> = [];
  const envGets: Array<string> = [];
  let current: unknown = cwd;
  let cwdCount = 0;
  let existsCount = 0;

  on("fs.exists", (_$, e) => {
    existsCount++;

    return exist(String(e.path));
  });

  on("session.cwd", () => {
    cwdCount++;

    return typeof current === "string" ? { value: current } : current;
  });

  on("env.get", (_$, e) => {
    envGets.push(String(e.name));

    if (typeof home === "object" && home) {
      return home;
    }

    const value = e.name === "HOME" ? (home ?? undefined) : e.name === "PATH" ? (pathVar ?? undefined) : e.name === "DPRINT_INSTALL" ? install : undefined;

    return { value };
  });

  on("process.run", (_$, e) => {
    const argv = e.argv as Array<string>;

    runs.push({ argv: [...argv], init: { ...(e.init as Record<string, unknown>) } });

    return run(argv);
  });

  on("ui.toast", (_$, e) => {
    toasts.push({ text: String(e.text), timeoutMs: e.timeoutMs as number | undefined });

    return { value: undefined };
  });

  // the engine refuses a session.start answer without `cwd`
  on("session.start", () => START_NEXT);

  on("tool.call", (_$, e) => ({ result: toolResult(e) }));

  const clock = mock.clock(on);

  /** Fires `event` as Claude Code, waits until the detached check has settled, resolves to the event's result. */
  const fire = async (event: string, e: Record<string, unknown> = event === "session.start" ? START : {}) => {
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

test("no config in the cwd or above (up to .git) -> no process.run and no toast on every hook path", async ($, on) => {
  const dir = repo();
  const { fire, bashIn, runs, toasts } = setup($, on, { cwd: dir, run: () => DENY });

  expect(await fire("session.start")).toEqual(START_NEXT);

  expect(await bashIn(dir)).toEqual({ result: NEXT });

  expect(await fire("tool.call", { tool: "EnterWorktree" })).toEqual({ result: NEXT });

  expect(await fire("tool.call", { tool: "ExitWorktree" })).toEqual({ result: NEXT });

  expect(runs).toEqual([]);
  expect(toasts.length).toBe(0);
});

for (const name of CONFIG_NAMES) {
  test(`config ${name} in the cwd -> the PATH dprint is probed with --version; it runs -> no toast`, async ($, on) => {
    const dir = withConfig(repo(), name);
    const { fire, runs, toasts } = setup($, on, { cwd: dir });

    await fire("session.start");

    expect(runs).toEqual([{ argv: PATH_ARGV, init: PROBE_INIT }]);
    expect(toasts.length).toBe(0);
  });
}

test("nothing on PATH, ~/.dprint/bin/dprint exists -> it is the pick: probed as $HOME/.dprint/bin/dprint --version, no toast", async ($, on) => {
  const dir = withConfig(repo());
  const { fire, runs, toasts } = setup($, on, { cwd: dir, bins: [HOME_DPRINT] });

  await fire("session.start");

  expect(runs.map((r) => r.argv)).toEqual([[HOME_DPRINT, "--version"]]);
  expect(toasts.length).toBe(0);
});

test("HOME unset -> the ~/.dprint/bin step is skipped, npx is probed; probes run in /", async ($, on) => {
  const dir = withConfig(repo());
  const { fire, runs, toasts } = setup($, on, { cwd: dir, home: null, bins: [] });

  await fire("session.start");

  expect(runs).toEqual([{ argv: NPX_ARGV, init: { cwd: "/", timeoutMs: 10_000 } }]);
  expect(toasts.length).toBe(0);
});

test("HOME set to a dir that does not exist -> probes run in /, not in the missing HOME", async ($, on) => {
  const dir = withConfig(repo());
  const { fire, runs, toasts } = setup($, on, { cwd: dir, home: "/nonexistent-dprint-home" });

  await fire("session.start");

  expect(runs).toEqual([{ argv: [PATH_DPRINT, "--version"], init: { cwd: "/", timeoutMs: 10_000 } }]);
  expect(toasts.length).toBe(0);
});

test("no PATH or ~/.dprint/bin dprint, a cached npx dprint runs (--no: never downloads) -> no toast; probed in HOME with a 10 s timeout", async ($, on) => {
  const dir = withConfig(repo());
  const { fire, runs, toasts } = setup($, on, { cwd: dir, bins: [] });

  await fire("session.start");

  expect(runs).toEqual([{ argv: NPX_ARGV, init: PROBE_INIT }]);
  expect(toasts.length).toBe(0);
});

const REASONS: Array<[string, unknown, string]> = [
  ["cannot start or times out", DENY, COULD_NOT_START],
  ["exits non-zero", EXIT_1, `${PATH_DPRINT} --version exited 1`],
  ["prints no dprint version", NOT_DPRINT, `${PATH_DPRINT} --version printed no dprint version`],
  ["is 0.49.0", ver("dprint 0.49.0\n"), `${PATH_DPRINT} is dprint 0.49.0, the plugin needs >= 0.50.0`],
  ["is 0.50.0-rc.1 (prerelease of the minimum)", ver("dprint 0.50.0-rc.1\n"), `${PATH_DPRINT} is dprint 0.50.0-rc.1, the plugin needs >= 0.50.0`],
  ["prints a bare major version", ver("dprint 1\n"), `${PATH_DPRINT} --version printed no dprint version`],
];

for (const [label, result, problem] of REASONS) {
  test(`the PATH pick ${label} -> one 15 s toast with that cause`, async ($, on) => {
    const dir = withConfig(repo());
    const { fire, runs, toasts } = setup($, on, { cwd: dir, run: () => result });

    await fire("session.start");

    expect(runs.map((r) => r.argv)).toEqual([PATH_ARGV]);
    expect(toasts).toEqual([{ text: toastText(dir, problem), timeoutMs: 15_000 }]);
  });
}

for (const out of ["dprint 0.50.0", "dprint 1.0.0", "\n dprint 0.50.0\n"]) {
  test(`the PATH pick prints ${JSON.stringify(out)} -> usable, no toast`, async ($, on) => {
    const dir = withConfig(repo());
    const { fire, toasts } = setup($, on, { cwd: dir, run: () => ver(out) });

    await fire("session.start");

    expect(toasts.length).toBe(0);
  });
}

const NPX_CASES: Array<[string, unknown, string]> = [
  ["a failing npx", EXIT_1, NOT_INSTALLED_TEXT],
  ["a non-starting or timed-out npx", DENY, "npx could not start or took over 10 s to answer --version"],
  ["a cached dprint printing no version", NOT_DPRINT, "npx --version printed no dprint version"],
  ["an old cached dprint", ver("dprint 0.49.0\n"), "npx is dprint 0.49.0, the plugin needs >= 0.50.0"],
];

for (const [label, result, problem] of NPX_CASES) {
  test(`npx leg: ${label} -> toast "${problem}"`, async ($, on) => {
    const dir = withConfig(repo());
    const { fire, runs, toasts } = setup($, on, { cwd: dir, bins: [], run: () => result });

    await fire("session.start");

    expect(runs.map((r) => r.argv)).toEqual([NPX_ARGV]);
    expect(toasts).toEqual([{ text: toastText(dir, problem), timeoutMs: 15_000 }]);
  });
}

test("a broken PATH dprint is judged alone: no fall-through to a working ~/.dprint/bin one (what findDprint would pick)", async ($, on) => {
  const dir = withConfig(repo());

  const { fire, runs, toasts } = setup($, on, {
    cwd: dir,
    bins: [PATH_DPRINT, HOME_DPRINT],
    run: (argv) => (argv[0] === PATH_DPRINT ? EXIT_1 : OK),
  });

  await fire("session.start");

  expect(runs.map((r) => r.argv)).toEqual([PATH_ARGV]);
  expect(toasts).toEqual([{ text: toastText(dir, `${PATH_DPRINT} --version exited 1`), timeoutMs: 15_000 }]);
});

const PICK_CASES: Array<[string, Array<string>, string, string]> = [
  ["/p0:/p1", [PATH_DPRINT], "/p1/dprint", "the first existing entry"],
  ["/p0:/p1", ["/p0/dprint", PATH_DPRINT], "/p0/dprint", "the earlier entry wins"],
  ["relative:/p1", ["relative/dprint", PATH_DPRINT], "/p1/dprint", "a relative entry is skipped"],
  ["::/p1", [PATH_DPRINT], "/p1/dprint", "empty entries are skipped"],
  ["/p1/", [PATH_DPRINT], "/p1/dprint", "a trailing slash is stripped"],
];

for (const [pathVar, bins, pick, label] of PICK_CASES) {
  test(`PATH pick order: ${label} (PATH=${pathVar})`, async ($, on) => {
    const dir = withConfig(repo());
    const { fire, runs } = setup($, on, { cwd: dir, path: pathVar, bins, run: () => EXIT_1 });

    await fire("session.start");

    expect(runs.map((r) => r.argv)).toEqual([[pick, "--version"]]);
  });
}

test("PATH unset -> no PATH candidates, the ~/.dprint/bin step decides", async ($, on) => {
  const dir = withConfig(repo());
  const { fire, runs } = setup($, on, { cwd: dir, path: null, bins: [HOME_DPRINT, PATH_DPRINT] });

  await fire("session.start");

  expect(runs.map((r) => r.argv)).toEqual([[HOME_DPRINT, "--version"]]);
});

for (const tool of ["EnterWorktree", "ExitWorktree"]) {
  test(`${tool} without a dir in its result falls back to the session cwd`, async ($, on) => {
    const dir = withConfig(repo());
    const { fire, toasts } = setup($, on, { cwd: dir, run: () => DENY });

    await fire("tool.call", { tool });

    expect(toasts.map((t) => t.text)).toEqual([toastText(dir, COULD_NOT_START)]);
  });
}

test("a successful probe is cached: a second config dir spawns nothing", async ($, on) => {
  const a = withConfig(repo());
  const b = withConfig(repo());
  const { bashIn, runs, toasts } = setup($, on);

  await bashIn(a);

  await bashIn(b);

  expect(runs.length).toBe(1);
  expect(toasts.length).toBe(0);
});

test("concurrent events share one in-flight probe", async ($, on) => {
  const dir = withConfig(repo());
  const { clock, toasts, runs } = setup($, on, { cwd: dir, run: () => DENY });

  // both hooks always check (a Bash call could skip on lastDir and leave the shared probe unexercised)
  await Promise.all([$.session.start(START), $.tool.call({ tool: "EnterWorktree", tool_response: { worktreePath: dir } })]);

  await clock.settle();

  expect(runs.length).toBe(1);
  expect(toasts.length).toBe(1);
});

test("the hook returns next's result unchanged; a rejecting fs.exists -> no throw, no probe, no toast", async ($, on) => {
  const dir = repo();
  const { fire, bashIn, runs, toasts } = setup($, on, { cwd: dir, exists: () => ({ deny: "boom" }), run: () => DENY });

  expect(await fire("session.start")).toEqual(START_NEXT);

  // a fresh dir, so the walk with the rejecting fs.exists really runs
  expect(await bashIn(repo())).toEqual({ result: NEXT });

  expect(await fire("tool.call", { tool: "EnterWorktree" })).toEqual({ result: NEXT });

  expect(await fire("tool.call", { tool: "ExitWorktree" })).toEqual({ result: NEXT });

  expect(runs).toEqual([]);
  expect(toasts.length).toBe(0);
});

test("a rejecting session.cwd -> next's result unchanged, no throw, no toast", async ($, on) => {
  const { fire, toasts } = setup($, on, { cwd: { deny: "boom" }, run: () => DENY });

  expect(await fire("session.start")).toEqual(START_NEXT);

  expect(await fire("tool.call", { tool: "EnterWorktree" })).toEqual({ result: NEXT });

  expect(await fire("tool.call", { tool: "ExitWorktree" })).toEqual({ result: NEXT });

  expect(toasts.length).toBe(0);
});

test("a Bash call in the dir already checked does no filesystem work", async ($, on) => {
  const dir = repo(); // .git, no config: no toast, dprintRuns stays false
  const { fire, bashIn, runs, toasts, existsCalls } = setup($, on, { cwd: dir, run: () => DENY });

  await fire("session.start");

  const before = existsCalls();

  expect(before > 0).toBe(true);

  await bashIn(dir);

  expect(existsCalls()).toBe(before);
  expect(runs).toEqual([]);
  expect(toasts.length).toBe(0);
});

test("a Bash call after a cd checks the new dir", async ($, on) => {
  const bare = repo();
  const configDir = withConfig(repo());
  const { fire, bashIn, runs, toasts } = setup($, on, { cwd: bare, run: () => DENY });

  await fire("session.start");

  expect(runs).toEqual([]);

  await bashIn(configDir);

  expect(runs.length).toBe(1);
  expect(toasts.map((t) => t.text)).toEqual([toastText(configDir, COULD_NOT_START)]);
});

test("after a successful probe a Bash call makes no engine call", async ($, on) => {
  const a = withConfig(repo());
  const b = withConfig(repo());
  const { bashIn, runs, toasts, cwdReads, existsCalls } = setup($, on);

  await bashIn(a);

  expect(runs.length).toBe(1);

  const reads = cwdReads();
  const walked = existsCalls();

  await bashIn(b);

  expect(cwdReads()).toBe(reads);
  expect(existsCalls()).toBe(walked);
  expect(toasts.length).toBe(0);
});

test("DPRINT_INSTALL/bin/dprint is the fallback when set (and ~/.dprint/bin is then not looked at)", async ($, on) => {
  const dir = withConfig(repo());
  const install = "/opt/dprint-install/";
  const probed: Array<string> = [];

  const { fire, runs, toasts } = setup($, on, {
    cwd: dir,
    install,
    bins: [],
    exists: (p) => {
      probed.push(p);

      return { value: p === HOME || p === "/opt/dprint-install/bin/dprint" || files.has(p) };
    },
    run: () => OK,
  });

  await fire("session.start");

  expect(runs.map((r) => r.argv)).toEqual([["/opt/dprint-install/bin/dprint", "--version"]]);
  expect(toasts.length).toBe(0);
  expect(probed.includes(`${HOME}/.dprint/bin/dprint`)).toBe(false);
});

test("a config in an ancestor below the git root counts; above the git root it does not; a worktree is its own root", async ($, on) => {
  const outer = withConfig(repo()); // above the repo root: must not count
  const root = `${outer}/repo`;

  files.add(`${root}/.git`);

  const sub = `${root}/pkg`;
  const sub2 = `${root}/pkg2`;
  const wt = `${root}/wt`;

  files.add(`${wt}/.git`); // a worktree has a .git file, which counts as a root like a .git dir

  const { bashIn, clock, runs, toasts } = setup($, on, { run: () => DENY });

  await bashIn(sub);

  expect(runs).toEqual([]);
  expect(toasts.length).toBe(0);

  withConfig(root); // at the repo root: counts for pkg2

  await bashIn(sub2);

  expect(runs.length).toBe(1);
  expect(toasts.map((t) => t.text)).toEqual([toastText(sub2, COULD_NOT_START)]);

  // the failed probe is cached and the toast window is over, so a found config would toast again: no new toast
  // proves the walk stopped at wt
  await clock.advance(16_000);

  await bashIn(`${wt}/src`);

  expect(toasts.length).toBe(1);
});

test("one toast per 15 s across hooks and dirs (the cause is machine-wide), the next one after 15 s", async ($, on) => {
  const dir = withConfig(repo());
  const other = withConfig(repo());
  const third = withConfig(repo());
  const { fire, bashIn, clock, toasts } = setup($, on, { cwd: dir, run: () => DENY });

  await fire("tool.call", { tool: "EnterWorktree" });

  await bashIn(dir); // already checked by EnterWorktree: no-op

  // other is recorded as handled during the window and not re-checked later (accepted: the cause was just toasted)
  await bashIn(other);

  expect(toasts.length).toBe(1);

  await clock.advance(16_000);

  await bashIn(third);

  expect(toasts.map((t) => t.text)).toEqual([toastText(dir, COULD_NOT_START), toastText(third, COULD_NOT_START)]);
});

test("worktree tools check the dir their result names; Bash checks the session cwd", async ($, on) => {
  const stale = withConfig(repo()); // the session cwd: has a config, must never be the dir checked
  const bare = repo();
  const restored = withConfig(repo());
  const moved = withConfig(repo());
  const { fire, bashIn, clock, runs, toasts } = setup($, on, { cwd: stale, run: () => DENY });

  await fire("tool.call", { tool: "EnterWorktree", tool_response: { worktreePath: bare } });

  expect(runs).toEqual([]);
  expect(toasts.length).toBe(0);

  await fire("tool.call", { tool: "ExitWorktree", tool_response: { restoredCwd: restored } });

  expect(toasts.map((t) => t.text)).toEqual([toastText(restored, COULD_NOT_START)]);

  await bashIn(bare);

  expect(await bashIn({ deny: "boom" })).toEqual({ result: NEXT }); // a refused session.cwd leaves the Bash result unchanged

  expect(runs.length).toBe(1);
  expect(toasts.length).toBe(1);

  await clock.advance(16_000); // past the toast window

  await bashIn(moved);

  expect(toasts.map((t) => t.text)).toEqual([toastText(restored, COULD_NOT_START), toastText(moved, COULD_NOT_START)]);
});

test("a failed probe is cached for 30 s (the new dir still gets its toast), then re-probed", async ($, on) => {
  const a = withConfig(repo());
  const b = withConfig(repo());
  const c = withConfig(repo());
  let result: unknown = DENY;
  const { bashIn, clock, runs, toasts } = setup($, on, { run: () => result });

  await bashIn(a);

  expect(runs.length).toBe(1);

  await clock.advance(16_000);

  await bashIn(b);

  expect(runs.length).toBe(1); // within 30 s: no re-probe
  expect(toasts.map((t) => t.text)).toEqual([toastText(a, COULD_NOT_START), toastText(b, COULD_NOT_START)]);

  await clock.advance(15_000); // 31 s after the first probe

  result = OK;

  await bashIn(c);

  expect(runs.length).toBe(2); // re-probed, the PATH dprint runs
  expect(toasts.length).toBe(2);
});

test("a rejecting env.get is cached as a failed probe for 30 s, then re-probed; no toast", async ($, on) => {
  const a = withConfig(repo());
  const b = withConfig(repo());
  const c = withConfig(repo());
  const { bashIn, clock, runs, toasts, envGets } = setup($, on, { home: { deny: "boom" }, run: () => DENY });

  await bashIn(a);

  expect(envGets.length).toBe(3); // HOME, PATH and DPRINT_INSTALL are read together and all reject before any probe

  await clock.advance(10_000);

  await bashIn(b);

  expect(envGets.length).toBe(3); // within 30 s: no re-probe

  await clock.advance(21_000); // 31 s after the first probe

  await bashIn(c);

  expect(envGets.length).toBe(6); // re-probed
  expect(runs).toEqual([]);
  expect(toasts.length).toBe(0);
});

test("same dir after the toast window is not re-checked, another dir is", async ($, on) => {
  const a = withConfig(repo());
  const b = withConfig(repo());
  const { bashIn, clock, toasts, existsCalls } = setup($, on, { run: () => DENY });

  await bashIn(a);

  expect(toasts.map((t) => t.text)).toEqual([toastText(a, COULD_NOT_START)]);

  await clock.advance(16_000);

  const before = existsCalls();

  await bashIn(a);

  expect(existsCalls()).toBe(before); // same dir: no walk
  expect(toasts.length).toBe(1);

  await bashIn(b);

  expect(toasts.map((t) => t.text)).toEqual([toastText(a, COULD_NOT_START), toastText(b, COULD_NOT_START)]);
});

test("worktree tool output in the engine's { result } shape: ExitWorktree checks restoredCwd, never the worktree it left", async ($, on) => {
  const left = withConfig(repo()); // ExitWorktree's output also names the worktree just left
  const restored = withConfig(repo());
  const entered = withConfig(repo());

  const { fire, clock, toasts } = setup($, on, {
    cwd: "",
    run: () => DENY,
    toolResult: (e) => (e.tool === "ExitWorktree" ? { worktreePath: left, restoredCwd: restored } : { worktreePath: entered }),
  });

  await fire("tool.call", { tool: "ExitWorktree" });

  expect(toasts.map((t) => t.text)).toEqual([toastText(restored, COULD_NOT_START)]);

  await clock.advance(16_000);

  await fire("tool.call", { tool: "EnterWorktree" });

  expect(toasts.map((t) => t.text)).toEqual([toastText(restored, COULD_NOT_START), toastText(entered, COULD_NOT_START)]);
});
