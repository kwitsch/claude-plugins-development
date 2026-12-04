import type { Engine, Next, NoticeState, Probe, Problem } from "./types.js";

/**
 * dprint's config file names. A copy of `CONFIG_NAMES` (`skills/dprint/config-names.ts`): a hooks module
 * takes nothing from the skill scripts (they import node: modules); `tests/notice.test.ts` fails on drift.
 */
export const CONFIG_NAMES = [
  "dprint.json",
  "dprint.jsonc",
  ".dprint.json",
  ".dprint.jsonc",
  ".config/dprint.json",
  ".config/dprint.jsonc",
];

/** How long the cannot-run toast stays, in ms: long enough to read, short enough not to nag; a UX default, safe to change. */
export const TOAST_MS = 15_000;

/** Timeout of each dprint probe, in ms (same value as `NPX_PROBE_TIMEOUT_MS` in `find-dprint.ts`; these probes never download). */
export const PROBE_TIMEOUT_MS = 10_000;

/** How long a failed probe stays cached before the next event re-probes, in ms (same as `NPX_RETRY_MS` in `find-dprint.ts`). */
export const PROBE_RETRY_MS = 30_000;

/** Minimum dprint version the format hooks need (`dprint lsp`). A copy of `MIN_VERSION` (`skills/dprint/check-dprint.ts`); `tests/notice.test.ts` fails on drift. */
export const MIN_VERSION = "0.50.0";

/** The reason when no dprint exists on PATH, in `$DPRINT_INSTALL/bin` (default `~/.dprint/bin`) or in the npx cache (the wording lives only here). */
export const NOT_INSTALLED = "no dprint is installed (none on PATH, in $DPRINT_INSTALL/bin (default ~/.dprint/bin) or in the npx cache)";

async function clockNow($: Engine) {
  return $.clock.now().catch(() => Date.now());
}

/**
 * Whether `since` (a `$.clock.now()` stamp) is less than `ms` before `now`; a stamp in the future (the clock stepped back) counts as expired.
 *
 * @param since - Earlier `$.clock.now()` value.
 * @param ms - Window in ms.
 * @param now - The current `$.clock.now()` value.
 * @returns Whether the window is still open.
 */
export function withinMs(since: number, ms: number, now: number) {
  const age = now - since;

  return age >= 0 && age < ms;
}

/**
 * Parent of `dir`, string-wise (no Node `path`).
 *
 * @param dir - Absolute directory with `/` or `\` separators.
 * @returns The parent, or `""` at the top.
 */
export function parentOf(dir: string) {
  const i = Math.max(dir.lastIndexOf("/"), dir.lastIndexOf("\\"));

  if (i > 0) {
    return dir.slice(0, i);
  }

  return i === 0 && dir.length > 1 ? dir.slice(0, 1) : "";
}

/**
 * Judge one dprint: it must start and answer `--version` within {@link PROBE_TIMEOUT_MS}, exit 0, print
 * `dprint X.Y.Z` (the regex and compare rule of `check-dprint.ts`; a prerelease of an equal version sorts below)
 * and be at least {@link MIN_VERSION}.
 *
 * @param $ - Engine interface.
 * @param argv - Program and arguments, run without a shell.
 * @param cwd - Working directory of the run.
 * @param name - How the toast names this dprint (its path, or `npx`).
 * @returns Why it is not usable (`kind` for callers, `text` for the toast), `null` when it is.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export async function judge($: Engine, argv: Array<string>, cwd: string, name: string): Promise<Problem | null> {
  let r: Awaited<ReturnType<Engine["process"]["run"]>>;

  try {
    r = await $.process.run(argv, { cwd, timeoutMs: PROBE_TIMEOUT_MS });
  } catch {
    return { kind: "start", text: `${name} could not start or took over ${PROBE_TIMEOUT_MS / 1000} s to answer --version` };
  }

  if (r.exitCode !== 0) {
    return { kind: "exit", text: `${name} --version exited ${r.exitCode}` };
  }

  const m = /^dprint (\d+)\.(\d+)\.(\d+)(-\S+)?/.exec(r.stdout.trim());

  if (!m) {
    return { kind: "output", text: `${name} --version printed no dprint version` };
  }

  const min = MIN_VERSION.split(".").map(Number);
  let cmp = 0;

  for (let i = 0; i < 3 && cmp === 0; i++) {
    cmp = Number(m[i + 1]) - min[i];
  }

  if (cmp === 0 && m[4]) {
    cmp = -1;
  }

  if (cmp >= 0) {
    return null;
  }

  return { kind: "old", text: `${name} is dprint ${m[1]}.${m[2]}.${m[3]}${m[4] ?? ""}, the plugin needs >= ${MIN_VERSION}` };
}

/**
 * Why the dprint the MCP server's `findDprint` would pick is not usable, `null` when it is. Picks exactly one, in
 * `find-dprint.ts`'s order: the first `<PATH entry>/dprint` that exists, else `$DPRINT_INSTALL/bin/dprint` (default `$HOME/.dprint/bin/dprint`) if it
 * exists, else the npx cache; only the pick is run (`--version`), so a broken PATH dprint is never masked by a
 * working later one, as `findDprint` would not mask it either. Unlike `find-dprint.ts` (which runs on a format
 * request) this runs unprompted on every session start, cwd change and worktree switch, so npx gets `--no` (no download) and every probe runs
 * in HOME (else `/`), never in the project, whose `node_modules/.bin` npx would prefer. Concurrent callers share one
 * probe; a success is cached for the life of the module, a failure for {@link PROBE_RETRY_MS}.
 *
 * @param $ - Engine interface.
 * @param st - The entry's state (probe cache, success flag).
 * @returns Why the pick is unusable, `null` when it is usable.
 */
export async function dprintProblem($: Engine, st: NoticeState) {
  const now = await clockNow($);

  const prev = st.probe;

  if (prev && (prev.failedAt === undefined || withinMs(prev.failedAt, PROBE_RETRY_MS, now))) {
    return prev.problem;
  }

  const entry: Probe = {
    problem: (async () => {
      const [home, pathVar, install] = await Promise.all([$.env.get("HOME"), $.env.get("PATH"), $.env.get("DPRINT_INSTALL")]);

      const cwd = home && (await $.fs.exists(home)) ? home : "/";

      const candidates = (pathVar ?? "")
        .split(":")
        .filter((d) => d.startsWith("/"))
        .map((d) => `${d.replace(/\/+$/, "")}/dprint`);

      const found = await Promise.all(candidates.map((p) => $.fs.exists(p)));

      let pick = candidates.find((_, i) => found[i]);
      const fallback = install ? `${install.replace(/\/+$/, "")}/bin/dprint` : home ? `${home}/.dprint/bin/dprint` : "";

      if (!pick && fallback && (await $.fs.exists(fallback))) {
        pick = fallback;
      }

      if (pick) {
        return (await judge($, [pick, "--version"], cwd, pick))?.text ?? null;
      }

      const npx = await judge($, ["npx", "--no", "--prefer-offline", "--", "dprint", "--version"], cwd, "npx");

      return npx?.kind === "exit" ? NOT_INSTALLED : (npx?.text ?? null);
    })(),
  };

  const fail = async () => {
    entry.failedAt = await clockNow($);
  };

  entry.problem.then((problem) => {
    if (problem === null) {
      st.dprintRuns = true;
    } else {
      void fail();
    }
  }, fail);

  st.probe = entry;

  return entry.problem;
}

/**
 * Show the cannot-run toast when `dir` or an ancestor up to the git repository or worktree root (as for the format
 * gate) holds one of {@link CONFIG_NAMES} but the dprint the hooks would use is unusable (the toast names why). No config: nothing is probed and no toast. At most one
 * toast per {@link TOAST_MS}. Records every non-empty `dir` as `st.lastDir` first, also one skipped because dprint
 * runs or a toast was just shown.
 *
 * @param $ - Engine interface.
 * @param st - The entry's state (toast time, probe cache, success flag, last checked dir).
 * @param dir - Absolute directory to check; empty means unknown (no toast, `st.lastDir` kept).
 * @returns Resolves once the check (and any toast) is done.
 */
export async function warnIfNoDprint($: Engine, st: NoticeState, dir: string) {
  const recentlyShown = (now: number) => st.shownAt !== undefined && withinMs(st.shownAt, TOAST_MS, now);

  if (dir) {
    st.lastDir = dir;
  }

  if (!dir || st.dprintRuns || recentlyShown(await clockNow($))) {
    return;
  }

  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  let found = false;

  for (let d = dir; d && !found; d = parentOf(d)) {
    const base = d.endsWith(sep) ? d : d + sep;

    const [git, ...configs] = await Promise.all([".git", ...CONFIG_NAMES].map((n) => $.fs.exists(base + n)));

    found = configs.some(Boolean);

    if (git) {
      break;
    }
  }

  if (!found) {
    return;
  }

  const problem = await dprintProblem($, st);

  if (problem === null) {
    return;
  }

  const now = await clockNow($);

  if (recentlyShown(now)) {
    return;
  }

  st.shownAt = now;

  $.ui.toast(`dprint: ${dir} (or a parent up to the git root) has a dprint config but ${problem}; run /dprint:dprint init`, { timeoutMs: TOAST_MS });
}

/**
 * The directory the event left the session in: a worktree tool's own result (as the format gate reads it), else
 * the session cwd.
 *
 * @remarks
 * Each tool names its own field: `EnterWorktree` the new `worktreePath`, `ExitWorktree` the `restoredCwd` (its
 * output also carries the `worktreePath` it just left, which must not be checked). The engine hands a tool's output
 * back as `{ result }` in the chain's result; a `tool_response` on the event is read too.
 *
 * @param $ - Engine interface.
 * @param e - Event: `tool` names the worktree tool; may carry `tool_response`.
 * @param r - The chain's result.
 * @returns Absolute directory, or `""` when unknown.
 */
export async function resultingCwd($: Engine, e: unknown, r: unknown) {
  const ev = loose(e);
  const key = ev.tool === "ExitWorktree" ? "restoredCwd" : ev.tool === "EnterWorktree" ? "worktreePath" : null;

  if (key !== null) {
    for (const x of [ev.tool_response, loose(r).result, r]) {
      const dir = loose(x)[key];

      if (typeof dir === "string" && dir) {
        return dir;
      }
    }
  }

  return $.session.cwd();
}

type Loose = { tool?: unknown; tool_response?: unknown; result?: unknown; restoredCwd?: unknown; worktreePath?: unknown };

const loose = (value: unknown) => {
  const out: Loose = typeof value === "object" && value !== null ? value : {};

  return out;
};

/**
 * `session.start` and `EnterWorktree`/`ExitWorktree` hook body: run the event, then check the resulting cwd detached
 * (always, also when it equals the last checked dir).
 *
 * @param $ - Engine interface.
 * @param st - The entry's state.
 * @param e - Event, passed on unchanged.
 * @param next - Continues the hook chain.
 * @returns `next`'s result, unchanged.
 */
export async function afterSessionCwd($: Engine, st: NoticeState, e: unknown, next: Next) {
  const r = await next(e);

  // oxlint-disable-next-line landmines/no-silent-catch -- fail open: this background step is best effort
  void resultingCwd($, e, r).then((dir) => warnIfNoDprint($, st, dir)).catch(() => {});

  return r;
}

/**
 * `tool.call` hook body for `Bash`: run the call, then, unless dprint is known to run, check the session cwd detached
 * when it differs from the last checked dir (a `cd` in the call moved it).
 *
 * @param $ - Engine interface.
 * @param st - The entry's state.
 * @param e - Bash tool-call event, passed on unchanged.
 * @param next - Continues the hook chain.
 * @returns `next`'s result, unchanged.
 */
export async function afterBash($: Engine, st: NoticeState, e: unknown, next: Next) {
  const r = await next(e);

  if (!st.dprintRuns) {
    // oxlint-disable-next-line landmines/no-silent-catch -- fail open: this background step is best effort
    void resultingCwd($, e, r).then((dir) => (dir === st.lastDir ? undefined : warnIfNoDprint($, st, dir))).catch(() => {});
  }

  return r;
}
