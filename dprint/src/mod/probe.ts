import type { NoticeIo, NoticeState, Probe, Problem } from "./types.js";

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

async function clockNow(io: NoticeIo) {
  return io.now().catch(() => Date.now());
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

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

async function judge(io: NoticeIo, argv: Array<string>, cwd: string, name: string) {
  let r: Awaited<ReturnType<NoticeIo["run"]>>;

  try {
    r = await io.run(argv, { cwd, timeoutMs: PROBE_TIMEOUT_MS });
  } catch {
    return { kind: "start", text: `${name} could not start or took over ${PROBE_TIMEOUT_MS / 1000} s to answer --version` } satisfies Problem;
  }

  if (r.exitCode !== 0) {
    return { kind: "exit", text: `${name} --version exited ${r.exitCode}` } satisfies Problem;
  }

  const m = /^dprint (\d+)\.(\d+)\.(\d+)(-\S+)?/.exec(r.stdout.trim());

  if (!m) {
    return { kind: "output", text: `${name} --version printed no dprint version` } satisfies Problem;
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

  return { kind: "old", text: `${name} is dprint ${m[1]}.${m[2]}.${m[3]}${m[4] ?? ""}, the plugin needs >= ${MIN_VERSION}` } satisfies Problem;
}

async function dprintProblem(io: NoticeIo, st: NoticeState) {
  const now = await clockNow(io);

  const prev = st.probe;

  if (prev && (prev.failedAt === undefined || withinMs(prev.failedAt, PROBE_RETRY_MS, now))) {
    return prev.problem;
  }

  const entry: Probe = {
    problem: (async () => {
      const [home, pathVar, install] = await Promise.all([io.home(), io.pathVar(), io.install()]);

      const cwd = home && (await io.exists(home)) ? home : "/";

      const candidates = (pathVar ?? "")
        .split(":")
        .filter((d) => d.startsWith("/"))
        .map((d) => `${d.replace(/\/+$/, "")}/dprint`);

      const found = await Promise.all(candidates.map((p) => io.exists(p)));

      let pick = candidates.find((_, i) => found[i]);
      const fallback = install ? `${install.replace(/\/+$/, "")}/bin/dprint` : home ? `${home}/.dprint/bin/dprint` : "";

      if (!pick && fallback && (await io.exists(fallback))) {
        pick = fallback;
      }

      if (pick) {
        return (await judge(io, [pick, "--version"], cwd, pick))?.text ?? null;
      }

      const npx = await judge(io, ["npx", "--no", "--prefer-offline", "--", "dprint", "--version"], cwd, "npx");

      return npx?.kind === "exit" ? NOT_INSTALLED : (npx?.text ?? null);
    })(),
  };

  const fail = async (error?: unknown) => {
    if (error !== undefined) {
      io.debug(`the dprint probe failed: ${messageOf(error)}`);
    }

    entry.failedAt = await clockNow(io);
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

async function warnIfNoDprint(io: NoticeIo, st: NoticeState, dir: string) {
  const recentlyShown = (now: number) => st.shownAt !== undefined && withinMs(st.shownAt, TOAST_MS, now);

  if (dir) {
    st.lastDir = dir;
  }

  if (!dir || st.dprintRuns || recentlyShown(await clockNow(io))) {
    return;
  }

  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  let found = false;

  for (let d = dir; d && !found; d = parentOf(d)) {
    const base = d.endsWith(sep) ? d : d + sep;

    const [git, ...configs] = await Promise.all([".git", ...CONFIG_NAMES].map((n) => io.exists(base + n)));

    found = configs.some(Boolean);

    if (git) {
      break;
    }
  }

  if (!found) {
    return;
  }

  const problem = await dprintProblem(io, st);

  if (problem === null) {
    return;
  }

  const now = await clockNow(io);

  if (recentlyShown(now)) {
    return;
  }

  st.shownAt = now;

  io.toast(`dprint: ${dir} (or a parent up to the git root) has a dprint config but ${problem}; run /dprint:dprint init`, { timeoutMs: TOAST_MS });
}

async function resultingCwd(io: NoticeIo, e: unknown, r: unknown) {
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

  return io.cwd();
}

type Loose = { tool?: unknown; tool_response?: unknown; result?: unknown; restoredCwd?: unknown; worktreePath?: unknown };

const loose = (value: unknown) => {
  const out: Loose = typeof value === "object" && value !== null ? value : {};

  return out;
};

const failedOpen = (io: NoticeIo) => (error: unknown) => {
  io.debug(`the dprint notice failed open: ${messageOf(error)}`);
};

/**
 * `session.start` and `EnterWorktree`/`ExitWorktree` hook body: run the event, then check the resulting cwd detached
 * (always, also when it equals the last checked dir).
 *
 * @param io - The engine calls the notice makes.
 * @param st - The entry's state.
 * @param e - Event, passed on unchanged.
 * @param next - Continues the hook chain.
 * @returns `next`'s result, unchanged.
 */
export async function afterSessionCwd<E, R>(io: NoticeIo, st: NoticeState, e: E, next: (e: E) => Promise<R>) {
  const r = await next(e);

  void resultingCwd(io, e, r).then((dir) => warnIfNoDprint(io, st, dir)).catch(failedOpen(io));

  return r;
}

/**
 * `tool.call` hook body for `Bash`: run the call, then, unless dprint is known to run, check the session cwd detached
 * when it differs from the last checked dir (a `cd` in the call moved it).
 *
 * @param io - The engine calls the notice makes.
 * @param st - The entry's state.
 * @param e - Bash tool-call event, passed on unchanged.
 * @param next - Continues the hook chain.
 * @returns `next`'s result, unchanged.
 */
export async function afterBash<E, R>(io: NoticeIo, st: NoticeState, e: E, next: (e: E) => Promise<R>) {
  const r = await next(e);

  if (!st.dprintRuns) {
    void resultingCwd(io, e, r).then((dir) => (dir === st.lastDir ? undefined : warnIfNoDprint(io, st, dir))).catch(failedOpen(io));
  }

  return r;
}
