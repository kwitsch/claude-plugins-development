import type { Args, EngineInterface, EventResult, Next } from "claude-code";
import type { NoticeState, Probe, Problem } from "./types.js";

/**
 * dprint's config file names. A copy of `CONFIG_NAMES` (`skills/dprint/config-names.ts`): a hooks module
 * takes nothing from the skill scripts (they import node: modules); `test/notice.test.ts` fails on drift.
 */
export const CONFIG_NAMES = [
  "dprint.json",
  "dprint.jsonc",
  ".dprint.json",
  ".dprint.jsonc",
  ".config/dprint.json",
  ".config/dprint.jsonc",
];

const TOAST_MS = 15_000;

const PROBE_TIMEOUT_MS = 10_000;

const PROBE_RETRY_MS = 30_000;

const MIN_VERSION = "0.50.0";

const NOT_INSTALLED = "no dprint is installed (none on PATH, in $DPRINT_INSTALL/bin (default ~/.dprint/bin) or in the npx cache)";

async function clockNow($: EngineInterface) {
  return $.clock.now().catch(() => Date.now());
}

function withinMs(since: number, ms: number, now: number) {
  const age = now - since;

  return age >= 0 && age < ms;
}

function parentOf(dir: string) {
  const i = Math.max(dir.lastIndexOf("/"), dir.lastIndexOf("\\"));

  if (i > 0) {
    return dir.slice(0, i);
  }

  return i === 0 && dir.length > 1 ? dir.slice(0, 1) : "";
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
async function judge($: EngineInterface, argv: Array<string>, cwd: string, name: string): Promise<Problem | null> {
  let r: Awaited<ReturnType<EngineInterface["process"]["run"]>>;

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

async function dprintProblem($: EngineInterface, st: NoticeState) {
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

async function warnIfNoDprint($: EngineInterface, st: NoticeState, dir: string) {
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

async function resultingCwd(
  $: EngineInterface,
  e: Args<"session.start" | "tool.call">,
  r: EventResult<"session.start" | "tool.call">,
) {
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
export async function afterSessionCwd<N extends "session.start" | "tool.call", E extends Args<N>>(
  $: EngineInterface,
  st: NoticeState,
  e: E,
  next: Next<N, E>,
) {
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
export async function afterBash<E extends Args<"tool.call">>(
  $: EngineInterface,
  st: NoticeState,
  e: E,
  next: Next<"tool.call", E>,
) {
  const r = await next(e);

  if (!st.dprintRuns) {
    // oxlint-disable-next-line landmines/no-silent-catch -- fail open: this background step is best effort
    void resultingCwd($, e, r).then((dir) => (dir === st.lastDir ? undefined : warnIfNoDprint($, st, dir))).catch(() => {});
  }

  return r;
}
