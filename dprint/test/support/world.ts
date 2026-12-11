import type { SessionStartInput, ToolCallArgs } from "claude-code";
import { mock } from "claude-code/testing";
import type { Engine } from "claude-code/testing";

type On = Parameters<typeof mock.clock>[0];

type Deny = { deny: string };

type RunValue = { exitCode: number; stdout: string; stderr: string; isStdoutTruncated: boolean; isStderrTruncated: boolean };

/** What the fake `process.run` answers. */
export type RunReply = Deny | { value: RunValue };

/** What a worktree tool's result carries. */
export type WorktreeResult = { worktreePath?: string; restoredCwd?: string };

/** The fake world of one test. */
export type World = {
  /** The session cwd, or a refusal of `session.cwd`. */
  cwd?: string | Deny;
  /** Answers `fs.exists`, given the default answer (HOME, `bins` and every file the test registered). */
  exists?: (path: string, known: boolean) => boolean | Deny;
  /** Answers `process.run`. */
  run?: (argv: Array<string>) => RunReply;
  /** `HOME`: a value, unset (`null`) or a refusal of `env.get`. */
  home?: string | null | Deny;
  /** `PATH` (`null`: unset). */
  path?: string | null;
  /** The executables that exist. */
  bins?: Array<string>;
  /** What the worktree tools answer, by tool name. */
  toolResult?: (tool: string) => WorktreeResult | string;
  /** `DPRINT_INSTALL`. */
  install?: string;
};

/** The HOME of the default world. */
export const HOME = "/home/u";
/** The dprint under HOME. */
export const HOME_DPRINT = `${HOME}/.dprint/bin/dprint`;
/** The PATH of the default world. */
export const PATH_DIRS = "/p1:/p2";
/** The dprint on that PATH. */
export const PATH_DPRINT = "/p1/dprint";
/** The probe of the PATH dprint. */
export const PATH_ARGV = [PATH_DPRINT, "--version"];
/** The probe of the npx leg. */
export const NPX_ARGV = ["npx", "--no", "--prefer-offline", "--", "dprint", "--version"];
/** How a probe runs in HOME. */
export const PROBE_INIT = { cwd: HOME, timeoutMs: 10_000 };
/** An `EnterWorktree` call. */
export const ENTER: ToolCallArgs = { tool: "EnterWorktree" };
/** An `ExitWorktree` call. */
export const EXIT: ToolCallArgs = { tool: "ExitWorktree", action: "keep" };
/** What the next hook answers a tool call. */
export const NEXT = "next-result";
/** What the next hook answers a session start. */
export const START_NEXT = { cwd: "/start" };
/** A session start. */
export const START: SessionStartInput = { cwd: "/start", surface: "terminal", isInteractive: true };
/** The notice when no dprint is installed at all. */
export const NOT_INSTALLED_TEXT = "no dprint is installed (none on PATH, in $DPRINT_INSTALL/bin (default ~/.dprint/bin) or in the npx cache)";
/** The cause of a PATH dprint that cannot start. */
export const COULD_NOT_START = `${PATH_DPRINT} could not start or took over 10 s to answer --version`;

/**
 * A `dprint --version` run that printed `stdout`.
 *
 * @param stdout - What it printed.
 * @returns The run's answer.
 */
export const ver = (stdout: string): RunReply => ({ value: { exitCode: 0, stdout, stderr: "", isStdoutTruncated: false, isStderrTruncated: false } });

/** A `--version` that works. */
export const OK = ver("dprint 0.50.0\n");
/** A `--version` that exits 1. */
export const EXIT_1: RunReply = { value: { exitCode: 1, stdout: "", stderr: "", isStdoutTruncated: false, isStderrTruncated: false } };
/** A `--version` of another program. */
export const NOT_DPRINT = ver("not dprint\n");
/** A run that cannot start. */
export const DENY: RunReply = { deny: "spawn ENOENT" };

const files = new Set<string>();
let dirCount = 0;

/**
 * A fresh git repository path.
 *
 * @returns Its path.
 */
export function repo() {
  const d = `/v/repo${dirCount++}`;

  files.add(`${d}/.git`);

  return d;
}

/**
 * Gives a directory a dprint config.
 *
 * @param dir - The directory.
 * @param name - The config's name.
 * @returns The directory.
 */
export function withConfig(dir: string, name = "dprint.json") {
  files.add(`${dir}/${name}`);

  return dir;
}

/**
 * Marks a path as existing.
 *
 * @param path - The path.
 */
export function addFile(path: string) {
  files.add(path);
}

/**
 * The toast text for a directory.
 *
 * @param dir - Where the config is.
 * @param problem - The cause.
 * @returns The text.
 */
export const toastText = (dir: string, problem = NOT_INSTALLED_TEXT) => `dprint: ${dir} (or a parent up to the git root) has a dprint config but ${problem}; run /dprint:dprint init`;

type Toast = { text: string; timeoutMs?: number };

/**
 * Stubs every engine call of the module with the fake world.
 *
 * @param $ - The test's `$`.
 * @param on - The test's `on`.
 * @param w - The fake world.
 * @returns The module's calls and the helpers that drive it.
 */
export function setup($: Engine, on: On, w: World = {}) {
  const { cwd = "", run = () => OK, home = HOME, path: pathVar = PATH_DIRS, bins = [PATH_DPRINT], install, toolResult = () => NEXT } = w;
  const known = (p: string) => p === HOME || bins.includes(p) || files.has(p);
  const toasts: Array<Toast> = [];
  const runs: Array<{ argv: Array<string>; init: { cwd?: string; timeoutMs?: number } }> = [];
  const logs: Array<string> = [];
  const envGets: Array<string> = [];
  let current = cwd;
  let cwdCount = 0;
  let existsCount = 0;

  on("fs.exists", (_$, e) => {
    existsCount++;

    const r = w.exists ? w.exists(e.path, known(e.path)) : known(e.path);

    return typeof r === "boolean" ? { value: r } : r;
  });

  on("session.cwd", () => {
    cwdCount++;

    return typeof current === "string" ? { value: current } : current;
  });

  on("env.get", (_$, e) => {
    envGets.push(e.name);

    if (typeof home === "object" && home) {
      return home;
    }

    const value = e.name === "HOME" ? (home ?? undefined) : e.name === "PATH" ? (pathVar ?? undefined) : e.name === "DPRINT_INSTALL" ? install : undefined;

    return { value };
  });

  on("process.run", (_$, e) => {
    runs.push({ argv: [...e.argv], init: { ...e.init } });

    return run([...e.argv]);
  });

  on("ui.toast", (_$, e) => {
    toasts.push({ text: e.text, timeoutMs: e.timeoutMs });

    return { value: undefined };
  });

  on("ui.log", (_$, e) => {
    logs.push(e.text);

    return { value: undefined };
  });

  on("session.start", () => START_NEXT);

  on("tool.call", (_$, e) => ({ result: toolResult(e.tool) }));

  const clock = mock.clock(on);

  const settled = async <T>(p: Promise<T>) => {
    const r = await p;

    await clock.settle();

    return r;
  };

  const start = () => settled($.session.start(START));

  const call = (input: ToolCallArgs) => settled($.tool.call(input));

  const bashIn = (dir: string | Deny) => {
    current = dir;

    return call({ tool: "Bash", command: "cd somewhere" });
  };

  return { start, call, bashIn, clock, toasts, runs, logs, envGets, cwdReads: () => cwdCount, existsCalls: () => existsCount };
}
