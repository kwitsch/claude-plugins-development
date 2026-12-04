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

/** The part of the engine interface `$` this module uses. */
type Engine = {
  /** The session's directory and usage. */
  session: {
    /** The session's working directory. */
    cwd(): Promise<string>;
    /** Context fill and rate limits (an in-memory read). */
    usage(): Promise<Usage>;
  };
  /** Filesystem reads for the git lookup. */
  fs: GitFs;
  /** Time. */
  clock: {
    /** Calls `fn` every `ms` until cancelled; the engine does not wait for `fn`, so a slow call overlaps the next. */
    every(ms: number, fn: () => void): { cancel(): void };
  };
  /** User interface. */
  ui: {
    /** Redraws the render sites of an event. */
    invalidate(event: "ui.render"): void;
  };
};

/** A `ui.render` event of the StatusLine site; `props.text` is the status line command's output. */
type RenderEvent = { props: { text?: string } & Record<string, unknown> };

/** Continues the hook chain with an event. */
type Next<E, R> = (e: E) => Promise<R>;

/** A function hook taking event `E` and resolving `R`. */
type Hook<E, R> = ($: Engine, e: E, next: Next<E, R>) => Promise<R>;

/** The `on` the engine passes to `register`, one overload per hooked event. */
type On = {
  /** Arms the timer and draws the first line. */
  (event: "session.start", hook: Hook<unknown, unknown>): void;
  /** Stops the timer and drops the line (`/clear`, `/resume`, exit). */
  (event: "session.end", hook: Hook<unknown, unknown>): void;
  /** Redraws after every completed turn (main or subagent). */
  (event: "turn.complete", hook: Hook<unknown, unknown>): void;
  /** Redraws whenever the engine measures the session. */
  (event: "session.measure", hook: Hook<unknown, unknown>): void;
  /** Substitutes the StatusLine site's text. */
  (event: "ui.render", matcher: { component: "StatusLine" }, hook: ($: Engine, e: RenderEvent, next: (e: RenderEvent) => unknown) => unknown): void;
};

let shown: string | undefined;
let timer: { cancel(): void } | undefined;
let busy = false;
let generation = 0;

function reset(): void {
  generation++;

  timer?.cancel();

  timer = undefined;

  shown = undefined;

  busy = false;
}

async function refresh($: Engine): Promise<void> {
  if (busy) {
    return;
  }

  busy = true;

  const gen = generation;

  try {
    const [cwd, u] = await Promise.all([$.session.cwd(), $.session.usage()]);

    const git = await gitBranch(cwd, { exists: (path) => $.fs.exists(path), read: (path) => $.fs.read(path) });

    const c = u.context;
    const context = c.percent ?? (c.window ? ((c.tokens ?? 0) / c.window) * 100 : undefined);
    const used = (kind: string): number | undefined => u.rateLimits?.find((r) => r.kind === kind)?.percentUsed;
    const line = statusLine({ cwd, isGit: git.isGit, branch: git.branch, context, fiveHour: used("five_hour"), sevenDay: used("seven_day") });

    if (gen === generation && line !== shown) {
      shown = line;

      $.ui.invalidate("ui.render");
    }
  } catch {
  } finally {
    if (gen === generation) {
      busy = false;
    }
  }
}

const redraw: Hook<unknown, unknown> = async ($, e, next) => {
  const r = await next(e);

  await refresh($);

  return r;
};

/**
 * Registers the module's hooks.
 *
 * @param on - The engine's hook registration.
 */
export const register = (on: On): void => {
  on("session.start", async function sessionStart($, e, next) {
    const r = await next(e);

    reset();

    try {
      timer = $.clock.every(10_000, () => void refresh($));
    } catch {
    }

    await refresh($);

    return r;
  });

  on("session.end", async function sessionEnd(_$, e, next) {
    const r = await next(e);

    reset();

    return r;
  });

  on("turn.complete", redraw);

  on("session.measure", redraw);

  on("ui.render", { component: "StatusLine" }, function render($, e, next) {
    return shown === undefined ? next(e) : next({ ...e, props: { ...e.props, text: shown } });
  });
};
