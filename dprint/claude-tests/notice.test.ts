import { expect, mock, test } from "claude-code/testing";
import type { TestApi } from "claude-code/testing";
import { CONFIG_NAMES } from "./config-names.js";

// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- the engine's open event data
type EventData = Record<string, unknown>;

type Reply = { deny?: string; value?: string | boolean | { exitCode: number; stdout: string; stderr: string } };

type ToolReply = { worktreePath?: string; restoredCwd?: string };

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
const DENY = { deny: "spawn ENOENT" };
const NEXT = "next-result";
const START_NEXT = { cwd: "/start" };
const START = { source: "startup", cwd: "/start", surface: "terminal", isInteractive: true };
const NOT_INSTALLED_TEXT = "no dprint is installed (none on PATH, in $DPRINT_INSTALL/bin (default ~/.dprint/bin) or in the npx cache)";
const COULD_NOT_START = `${PATH_DPRINT} could not start or took over 10 s to answer --version`;

const files = new Set<string>();
let dirCount = 0;

function repo() {
  const d = `/v/repo${dirCount++}`;

  files.add(`${d}/.git`);

  return d;
}

function withConfig(dir: string, name = "dprint.json") {
  files.add(`${dir}/${name}`);

  return dir;
}

const toastText = (dir, problem = NOT_INSTALLED_TEXT) => `dprint: ${dir} (or a parent up to the git root) has a dprint config but ${problem}; run /dprint:dprint init`;

interface SetupOptions {
  cwd?: unknown;
  exists?: (p: string) => Reply;
  run?: (argv: Array<string>) => Reply;
  home?: unknown;
  path?: string | null;
  bins?: Array<string>;
  toolResult?: (e: EventData) => ToolReply | string;
  install?: string;
}

function setup($: TestApi, on: On, { cwd = "", exists, run = () => OK, home = HOME, path: pathVar = PATH_DIRS, bins = [PATH_DPRINT], toolResult = () => NEXT, install }: SetupOptions = {}) {
  const exist = exists ?? ((p) => ({ value: p === HOME || bins.includes(p) || files.has(p) }));
  const toasts: Array<{ text: string; timeoutMs?: number }> = [];
  const runs: Array<{ argv: Array<string>; init: EventData }> = [];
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
    const argv: Array<string> = Array.isArray(e.argv) ? e.argv : [];

    runs.push({ argv: [...argv], init: typeof e.init === "object" && e.init !== null ? { ...e.init } : {} });

    return run(argv);
  });

  on("ui.toast", (_$, e) => {
    toasts.push({ text: String(e.text), timeoutMs: typeof e.timeoutMs === "number" ? e.timeoutMs : undefined });

    return { value: undefined };
  });

  on("session.start", () => START_NEXT);

  on("tool.call", (_$, e) => ({ result: toolResult(e) }));

  const clock = mock.clock(on);

  const fire = async (event: string, e: EventData = event === "session.start" ? START : {}) => {
    const [ns, name] = event.split(".");

    const r = await $[ns][name](e);

    await clock.settle();

    return r;
  };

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

const REASONS: Array<[string, Reply, string]> = [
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

const NPX_CASES: Array<[string, Reply, string]> = [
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

  await Promise.all([$.session.start(START), $.tool.call({ tool: "EnterWorktree", tool_response: { worktreePath: dir } })]);

  await clock.settle();

  expect(runs.length).toBe(1);
  expect(toasts.length).toBe(1);
});

test("the hook returns next's result unchanged; a rejecting fs.exists -> no throw, no probe, no toast", async ($, on) => {
  const dir = repo();
  const { fire, bashIn, runs, toasts } = setup($, on, { cwd: dir, exists: () => ({ deny: "boom" }), run: () => DENY });

  expect(await fire("session.start")).toEqual(START_NEXT);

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
  const dir = repo();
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
  const outer = withConfig(repo());
  const root = `${outer}/repo`;

  files.add(`${root}/.git`);

  const sub = `${root}/pkg`;
  const sub2 = `${root}/pkg2`;
  const wt = `${root}/wt`;

  files.add(`${wt}/.git`);

  const { bashIn, clock, runs, toasts } = setup($, on, { run: () => DENY });

  await bashIn(sub);

  expect(runs).toEqual([]);
  expect(toasts.length).toBe(0);

  withConfig(root);

  await bashIn(sub2);

  expect(runs.length).toBe(1);
  expect(toasts.map((t) => t.text)).toEqual([toastText(sub2, COULD_NOT_START)]);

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

  await bashIn(dir);

  await bashIn(other);

  expect(toasts.length).toBe(1);

  await clock.advance(16_000);

  await bashIn(third);

  expect(toasts.map((t) => t.text)).toEqual([toastText(dir, COULD_NOT_START), toastText(third, COULD_NOT_START)]);
});

test("worktree tools check the dir their result names; Bash checks the session cwd", async ($, on) => {
  const stale = withConfig(repo());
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

  expect(await bashIn({ deny: "boom" })).toEqual({ result: NEXT });

  expect(runs.length).toBe(1);
  expect(toasts.length).toBe(1);

  await clock.advance(16_000);

  await bashIn(moved);

  expect(toasts.map((t) => t.text)).toEqual([toastText(restored, COULD_NOT_START), toastText(moved, COULD_NOT_START)]);
});

test("a failed probe is cached for 30 s (the new dir still gets its toast), then re-probed", async ($, on) => {
  const a = withConfig(repo());
  const b = withConfig(repo());
  const c = withConfig(repo());
  let result: Reply = DENY;
  const { bashIn, clock, runs, toasts } = setup($, on, { run: () => result });

  await bashIn(a);

  expect(runs.length).toBe(1);

  await clock.advance(16_000);

  await bashIn(b);

  expect(runs.length).toBe(1);
  expect(toasts.map((t) => t.text)).toEqual([toastText(a, COULD_NOT_START), toastText(b, COULD_NOT_START)]);

  await clock.advance(15_000);

  result = OK;

  await bashIn(c);

  expect(runs.length).toBe(2);
  expect(toasts.length).toBe(2);
});

test("a rejecting env.get is cached as a failed probe for 30 s, then re-probed; no toast", async ($, on) => {
  const a = withConfig(repo());
  const b = withConfig(repo());
  const c = withConfig(repo());
  const { bashIn, clock, runs, toasts, envGets } = setup($, on, { home: { deny: "boom" }, run: () => DENY });

  await bashIn(a);

  expect(envGets.length).toBe(3);

  await clock.advance(10_000);

  await bashIn(b);

  expect(envGets.length).toBe(3);

  await clock.advance(21_000);

  await bashIn(c);

  expect(envGets.length).toBe(6);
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

  expect(existsCalls()).toBe(before);
  expect(toasts.length).toBe(1);

  await bashIn(b);

  expect(toasts.map((t) => t.text)).toEqual([toastText(a, COULD_NOT_START), toastText(b, COULD_NOT_START)]);
});

test("worktree tool output in the engine's { result } shape: ExitWorktree checks restoredCwd, never the worktree it left", async ($, on) => {
  const left = withConfig(repo());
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
