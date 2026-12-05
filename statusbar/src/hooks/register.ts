import { binaryCandidates, reviewsRemaining } from "./coderabbit.js";
import { gitBranch, statusLine } from "./line.js";
import type { GitFs } from "./line.js";

/** One entry of `$.session.usage().rateLimits`. */
type RateLimit = {
  /** The window: `five_hour`, `seven_day`, ... */
  kind: string;
  /** How much of it is used, 0-100. */
  percentUsed: number;
};

/** What `$.session.usage()` resolves. */
type Usage = {
  /** The context fill. */
  context: {
    /** Tokens in the context. */
    tokens?: number;
    /** The context window size. */
    window?: number;
    /** The fill, 0-100; may be missing while tokens and window are known. */
    percent?: number;
  };
  /** The account's rate-limit windows; absent when Claude Code has none. */
  rateLimits?: ReadonlyArray<RateLimit>;
};

/** A `ui.render` event of the StatusLine site; `props.text` is the status line command's output. */
type RenderEvent = { props: { text?: string } };

/** A node of the render tree as the engine's factories and `next` hand it out; only passed on, never read. */
type UiNode = { type?: unknown; props?: unknown; children?: unknown };

/** What a render hook or `next` returns: a node, or nothing to draw. */
type Rendered = UiNode | null | undefined;

/** The node factories `$.ui.resolve` hands out for a render site. */
type Factories = {
  /** A flex container. */
  Box: (p: { flexDirection?: "row"; flexGrow?: number; children?: ReadonlyArray<Rendered> }) => UiNode;
  /** A text run. */
  Text: (p: { color?: "red"; children: ReadonlyArray<string> }) => UiNode;
};

/** What `$.process.run` resolves. */
type RunResult = {
  /** The exit code. */
  exitCode: number;
  /** The standard output. */
  stdout: string;
};

/** The part of the engine interface `$` this module uses. */
type Engine = {
  /** The session's directory and usage. */
  session: {
    /** The session's working directory. */
    cwd(): Promise<string>;
    /** Context fill and rate limits (an in-memory read). */
    usage(): Promise<Usage>;
  };
  /** Environment variables for the binary lookup. */
  env: {
    /** The value of a variable, `undefined` when unset. */
    get(name: string): Promise<string | undefined>;
  };
  /** Filesystem reads for the git lookup and the binary lookup. */
  fs: GitFs & {
    /** What lies at `path`; rejects when nothing does. */
    stat(path: string): Promise<{ kind: string }>;
  };
  /** Child processes. */
  process: {
    /** Runs `argv` and resolves its exit code and output; rejects on refusal, timeout or spawn error. */
    run(argv: ReadonlyArray<string>, init: { cwd?: string; timeoutMs: number }): Promise<RunResult>;
  };
  /** Time. */
  clock: {
    /** Calls `fn` every `ms` until cancelled; the engine does not wait for `fn`, so a slow call overlaps the next. */
    every(ms: number, fn: () => void): { cancel(): void };
  };
  /** User interface. */
  ui: {
    /** Redraws the render sites of an event. */
    invalidate(event: "ui.render"): void;
    /** The node factories of a render site. */
    resolve(e: RenderEvent): Factories;
  };
};

/** Continues the hook chain with an event. */
type Next<E, R> = (e: E) => Promise<R>;

/** A function hook taking event `E` and resolving `R`. */
type Hook<E, R> = ($: Engine, e: E, next: Next<E, R>) => Promise<R>;

/** The `on` the engine passes to `register`, one overload per hooked event. */
type On = {
  /** Arms the timer, draws the first line and, in an interactive session, polls CodeRabbit once; right after a `/clear` end it keeps the last rate-limit figures. */
  (event: "session.start", hook: Hook<{ isInteractive?: boolean }, unknown>): void;
  /** Drops the caches and the line and stops the timer (`/resume`, exit); after `/clear` it keeps the last rate-limit figures, re-arms the timer and redraws at once. */
  (event: "session.end", hook: Hook<{ reason?: string }, unknown>): void;
  /** Redraws after every completed turn (main or subagent) and polls CodeRabbit when due. */
  (event: "turn.complete", hook: Hook<unknown, unknown>): void;
  /** Redraws whenever the engine measures the session and polls CodeRabbit when due. */
  (event: "session.measure", hook: Hook<unknown, unknown>): void;
  /** Substitutes the StatusLine site's text and, with a CodeRabbit value, adds it at the right edge. */
  (event: "ui.render", matcher: { component: "StatusLine" }, hook: ($: Engine, e: RenderEvent, next: (e: RenderEvent) => Rendered | Promise<Rendered>) => Promise<Rendered>): void;
};

const TICK_MS = 10_000;
const POLL_TICKS = 6;
const REFUSED_TICKS = 30;
const PROBE_MS = 4000;

let shown: string | undefined;
let timer: { cancel(): void } | undefined;
let busy = false;
let generation = 0;
let interactive = false;
let ticks = 0;
let waitTicks = 0;
let polling = false;
let bin: string | null | undefined;
let rabbit: { key: string; remaining: number } | undefined;
let tail: number | undefined;
let seenKey: string | undefined;
let polledKey: string | undefined;

let lastFive: number | undefined;
let lastSeven: number | undefined;
let clearEnded = false;

const finiteOrUndefined = (v: number | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function reset(keepLimits = false) {
  generation++;

  timer?.cancel();

  timer = undefined;

  shown = undefined;

  busy = false;

  ticks = 0;

  waitTicks = 0;

  polling = false;

  rabbit = undefined;

  tail = undefined;

  seenKey = undefined;

  polledKey = undefined;

  if (!keepLimits) {
    lastFive = undefined;

    lastSeven = undefined;
  }
}

function armTimer($: Engine) {
  if (timer !== undefined) {
    return;
  }

  try {
    timer = $.clock.every(TICK_MS, () => {
      ticks++;

      void refresh($);
    });
  } catch {
  }
}

const gitAt = ($: Engine, cwd: string) => gitBranch(cwd, { exists: (path) => $.fs.exists(path), read: (path) => $.fs.read(path) });

const repoKey = (cwd: string, git: { isGit: boolean; root: string }) => (git.isGit ? git.root : cwd);

async function refresh($: Engine) {
  if (busy) {
    return;
  }

  busy = true;

  const gen = generation;

  try {
    const cwd = await $.session.cwd();

    const git = await gitAt($, cwd);

    if (gen === generation) {
      const key = repoKey(cwd, git);

      seenKey = key;

      if (rabbit !== undefined && rabbit.key !== key) {
        rabbit = undefined;
      }

      if (polledKey !== undefined && polledKey !== key) {
        polledKey = undefined;

        waitTicks = 0;
      }
    }

    const u = await $.session.usage();

    const c = u.context;
    const context = c.percent ?? (c.window ? ((c.tokens ?? 0) / c.window) * 100 : undefined);
    const used = (kind: string) => finiteOrUndefined(u.rateLimits?.find((r) => r.kind === kind)?.percentUsed);
    const five = used("five_hour");
    const seven = used("seven_day");

    if (gen === generation) {
      if (five !== undefined) {
        lastFive = five;
      }

      if (seven !== undefined) {
        lastSeven = seven;
      }
    }

    const line = statusLine({ cwd, isGit: git.isGit, branch: git.branch, root: git.root, worktree: git.worktree, context, fiveHour: five ?? lastFive, sevenDay: seven ?? lastSeven });

    const t = rabbit?.remaining;

    if (gen === generation && (line !== shown || t !== tail)) {
      shown = line;

      tail = t;

      $.ui.invalidate("ui.render");
    }
  } catch {
  } finally {
    if (gen === generation) {
      busy = false;
    }
  }
}

async function findBinary($: Engine) {
  const [pathVar, home] = await Promise.all([$.env.get("PATH"), $.env.get("HOME")]);

  const candidates = binaryCandidates("coderabbit", pathVar, home);

  const found = await Promise.all(
    candidates.map((p) =>
      $.fs.stat(p).then(
        (s) => s.kind !== "dir",
        (error: unknown) => {
          if (/ENOENT|ENOTDIR|no such file|not found|does not exist/i.test(String(error))) {
            return false;
          }

          throw error;
        },
      )
    ),
  );

  return candidates.find((_, i) => found[i]);
}

async function pollRabbit($: Engine) {
  if (!interactive || polling || ticks < waitTicks) {
    return false;
  }

  polling = true;

  const gen = generation;

  ticks = 0;

  waitTicks = POLL_TICKS;

  try {
    if (bin === undefined) {
      const found = (await findBinary($)) ?? null;

      if (gen !== generation) {
        return false;
      }

      bin = found;
    }

    const exe = bin;

    if (exe === null) {
      return false;
    }

    const cwd = await $.session.cwd();

    const key = repoKey(cwd, await gitAt($, cwd));

    if (gen !== generation) {
      return false;
    }

    polledKey = key;

    const stale = () => seenKey !== undefined && seenKey !== key;

    let r: RunResult;

    try {
      r = await $.process.run([exe, "usage", "--agent"], { cwd, timeoutMs: PROBE_MS });
    } catch {
      if (gen === generation && !stale()) {
        waitTicks = REFUSED_TICKS;
      }

      return false;
    }

    const remaining = r.exitCode === 0 ? reviewsRemaining(r.stdout) : undefined;

    if (remaining === undefined || gen !== generation) {
      return false;
    }

    if (stale()) {
      waitTicks = 0;

      return false;
    }

    const changed = rabbit?.key !== key || rabbit.remaining !== remaining;

    rabbit = { key, remaining };

    return changed;
  } catch {
    return false;
  } finally {
    if (gen === generation) {
      polling = false;
    }
  }
}

const redraw: Hook<unknown, unknown> = async ($, e, next) => {
  const r = await next(e);

  armTimer($);

  await refresh($);

  if (await pollRabbit($)) {
    await refresh($);
  }

  return r;
};

/**
 * Registers the module's hooks.
 *
 * @param on - The engine's hook registration.
 */
export const register = (on: On) => {
  on("session.start", async function sessionStart($, e, next) {
    const r = await next(e);

    reset(clearEnded);

    clearEnded = false;

    interactive = e.isInteractive === true;

    bin = undefined;

    armTimer($);

    await refresh($);

    if (await pollRabbit($)) {
      await refresh($);
    }

    return r;
  });

  on("session.end", async function sessionEnd($, e, next) {
    const r = await next(e);

    const clear = e.reason === "clear";

    reset(clear);

    clearEnded = clear;

    if (clear) {
      armTimer($);

      await refresh($);
    }

    return r;
  });

  on("turn.complete", redraw);

  on("session.measure", redraw);

  on("ui.render", { component: "StatusLine" }, async function render($, e, next) {
    if (shown === undefined) {
      return next(e);
    }

    const plain = { ...e, props: { ...e.props, text: shown } };

    if (tail === undefined) {
      return next(plain);
    }

    const remaining = tail;
    let factories: Factories;

    try {
      factories = $.ui.resolve(e);
    } catch {
      return next(plain);
    }

    const left = await next(plain);

    if (left === null || left === undefined) {
      return left;
    }

    try {
      const { Box, Text } = factories;
      const style: { color?: "red" } = remaining === 0 ? { color: "red" } : {};

      return Box({ flexDirection: "row", children: [left, Box({ flexGrow: 1 }), Text({ ...style, children: [`\u{1F407} ${remaining}`] })] });
    } catch {
      return left;
    }
  });
};
