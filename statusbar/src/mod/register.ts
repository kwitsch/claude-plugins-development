import type { EngineInterface, Register } from "claude-code";
import { binaryCandidates, reviewsRemaining } from "./coderabbit.js";
import { boxesWidth, statusFields, statusLine } from "./line/fields.js";
import { gitBranch } from "./line/git.js";
import type { Field, FieldColor } from "./line/types.js";

type RunResult = Awaited<ReturnType<EngineInterface["process"]["run"]>>;

const TICK_MS = 10_000;
const POLL_TICKS = 6;
const REFUSED_TICKS = 30;
const PROBE_MS = 4000;

const BOX_ROWS = 3;

let shown: string | undefined;
let fields: ReadonlyArray<Field> | undefined;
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

function reset() {
  generation++;

  timer?.cancel();

  timer = undefined;

  shown = undefined;

  fields = undefined;

  busy = false;

  ticks = 0;

  waitTicks = 0;

  polling = false;

  rabbit = undefined;

  tail = undefined;

  seenKey = undefined;

  polledKey = undefined;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function debug($: EngineInterface, text: string) {
  try {
    $.ui.log(text, { to: "debug" });

    return true;
  } catch {
    return false;
  }
}

function armTimer($: EngineInterface) {
  if (timer !== undefined) {
    return;
  }

  try {
    timer = $.clock.every(TICK_MS, () => {
      ticks++;

      void refresh($);
    });
  } catch (error) {
    debug($, `arming the refresh timer failed: ${messageOf(error)}`);
  }
}

const gitAt = ($: EngineInterface, cwd: string) => gitBranch(cwd, { exists: (path) => $.fs.exists(path), read: (path) => $.fs.read(path) });

const repoKey = (cwd: string, git: { isGit: boolean; root: string }) => (git.isGit ? git.root : cwd);

async function refresh($: EngineInterface) {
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
    const used = (kind: string) => u.rateLimits?.find((r) => r.kind === kind)?.percentUsed;
    const input = { cwd, isGit: git.isGit, branch: git.branch, root: git.root, worktree: git.worktree, context, fiveHour: used("five_hour"), sevenDay: used("seven_day") };
    const f = statusFields(input);
    const line = statusLine(input);

    const t = rabbit?.remaining;

    if (gen === generation && (line !== shown || t !== tail)) {
      shown = line;

      fields = f;

      tail = t;

      $.ui.invalidate("ui.render");
    }
  } catch (error) {
    debug($, `refreshing the status line failed: ${messageOf(error)}`);
  } finally {
    if (gen === generation) {
      busy = false;
    }
  }
}

async function findBinary($: EngineInterface) {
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

async function pollRabbit($: EngineInterface) {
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

async function redraw<T>($: EngineInterface, run: () => Promise<T>) {
  const r = await run();

  armTimer($);

  await refresh($);

  if (await pollRabbit($)) {
    await refresh($);
  }

  return r;
}

/**
 * Registers the module's hooks.
 *
 * @param on - The engine's hook registration.
 */
export const register: Register = (on) => {
  on("session.start", async function sessionStart($, e, next) {
    const r = await next(e);

    reset();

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

    reset();

    if (e.reason === "clear") {
      armTimer($);

      await refresh($);
    }

    return r;
  });

  on("turn.complete", async function turnComplete($, e, next) {
    return redraw($, () => next(e));
  });

  on("session.measure", async function sessionMeasure($, e, next) {
    return redraw($, () => next(e));
  });

  on("ui.render", { component: "StatusLine" }, async function render($, e, next) {
    if (shown === undefined || fields === undefined) {
      return next(e);
    }

    const plain = { ...e, props: { ...e.props, text: shown } };
    const cells = fields;
    const remaining = tail;
    const rabbitText = remaining === undefined ? undefined : `\u{1F407} ${remaining}`;
    const { maxRows, columns } = e.props;

    const boxed = typeof maxRows === "number" && Number.isFinite(maxRows) && maxRows >= BOX_ROWS && typeof columns === "number" && Number.isFinite(columns)
      && columns >= boxesWidth([...cells.map((c) => c.text), ...(rabbitText === undefined ? [] : [rabbitText])]);

    if (!boxed && remaining === undefined) {
      return next(plain);
    }

    let factories: ReturnType<EngineInterface["ui"]["resolve"]>;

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

      if (!boxed) {
        const style: { color?: "red" } = remaining === 0 ? { color: "red" } : {};

        return Box({ flexDirection: "row", children: [left, Box({ flexGrow: 1 }), Text({ ...style, children: rabbitText === undefined ? [] : [rabbitText] })] });
      }

      const box = (text: string, color: FieldColor | undefined) =>
        Box({
          borderStyle: "round",
          ...(color && { borderColor: color }),
          children: [Text({ ...(color && { color }), wrap: "truncate-end", children: [text] })],
        });

      const row = cells.map((c) => box(c.text, c.color));

      return Box({ flexDirection: "row", children: rabbitText === undefined ? row : [...row, Box({ flexGrow: 1 }), box(rabbitText, remaining === 0 ? "red" : undefined)] });
    } catch {
      return left;
    }
  });

  on("ui.render", { component: "PromptHint" }, function hidePromptHint($, e, next) {
    try {
      return $.ui.resolve(e).Box({});
    } catch {
      return next(e);
    }
  });
};
