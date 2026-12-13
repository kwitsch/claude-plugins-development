import type { EngineInterface, On, PluginOptions } from "claude-code";
import { dropEndedAgents, watchBackground } from "./background.js";
import type { Background } from "./background.js";
import { hintTail } from "./countdown.js";
import type { Countdown } from "./countdown.js";
import { limitsFrom } from "./limits.js";
import type { Limits } from "./limits.js";
import { coldCacheDelay, coldCacheDue, turnEndTrigger } from "./policy.js";
import { AUTO_COMPACT_WARNING, CONTINUE_AFTER_COMPACT, QUEUED_TEXT } from "./texts.js";
import { COMPACT_SPEC, COMPACT_TOOL, parseCompactInput } from "./tool.js";

const TOAST_MS = 10_000;

const TICK_MS = 15_000;

const TAIL_GAP = "  ";

type Memory = {
  background: Background;
  running: boolean;
  registered: boolean;
  queued: boolean;
  epoch: number;
  requested: { instructions: string | undefined } | undefined;
  compactedFor: number;
  countdown: Countdown | undefined;
  percent: number | undefined;
  shown: string | undefined;
  ticker: { cancel(): void } | undefined;
  timer: { cancel(): void } | undefined;
};

const freshMemory = () => {
  const fresh: Memory = { background: new Map(), running: false, registered: false, queued: false, epoch: 0, requested: undefined, compactedFor: 0, countdown: undefined, percent: undefined, shown: undefined, ticker: undefined, timer: undefined };

  return fresh;
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const debug = ($: EngineInterface, text: string) => {
  $.ui.log(text, { to: "debug" });
};

async function ensureTool($: EngineInterface, mem: Memory) {
  if (mem.registered) {
    return;
  }

  try {
    await $.tool.register(COMPACT_SPEC);

    mem.registered = true;
  } catch (error) {
    debug($, `registering the ${COMPACT_TOOL} tool failed: ${messageOf(error)}`);
  }
}

async function fillPercent($: EngineInterface) {
  const percent = (await $.session.usage()).context.percent;

  return typeof percent === "number" && Number.isFinite(percent) ? percent : 0;
}

function compactNow($: EngineInterface, mem: Memory, why: string, instructions?: string, followUp?: string) {
  const sendFollowUp = () => {
    if (followUp !== undefined) {
      // WARNING: not awaited, a default prompt.submit resolves only once the session is idle.
      void $.prompt.submit({ text: followUp }).catch((error: unknown) => debug($, `the follow-up prompt failed: ${messageOf(error)}`));
    }
  };

  if (mem.queued) {
    sendFollowUp();

    return;
  }

  const epoch = mem.epoch;

  mem.queued = true;

  const work = $.session
    .compact(instructions === undefined ? undefined : { instructions })
    .then((r) => {
      if (r.skip !== undefined) {
        debug($, `compaction (${why}) skipped: ${String(r.skip)}`);
      } else {
        mem.percent = undefined;

        if (mem.countdown !== undefined) {
          mem.countdown.compacted = true;
        }

        refreshQuietly($, mem);
      }
    })
    .catch((error: unknown) => debug($, `compaction (${why}) failed: ${messageOf(error)}`))
    .finally(() => {
      if (mem.epoch === epoch) {
        mem.queued = false;
      }

      sendFollowUp();
    });

  $.session.waitUntil(work, { label: "smart-compact" });
}

async function hasBackground($: EngineInterface, mem: Memory) {
  dropEndedAgents(mem.background, await $.agent.list().catch(() => undefined));

  return mem.background.size > 0;
}

async function atTurnEnd($: EngineInterface, mem: Memory, limits: Limits, reason: string) {
  const request = mem.requested;

  mem.requested = undefined;

  if (reason !== "answer") {
    return;
  }

  if (request !== undefined) {
    compactNow($, mem, "requested", request.instructions, CONTINUE_AFTER_COMPACT);

    return;
  }

  const trigger = turnEndTrigger(await fillPercent($), await hasBackground($, mem), limits);

  if (trigger !== undefined) {
    compactNow($, mem, `${trigger} limit`);
  }
}

async function coldCacheCheck($: EngineInterface, mem: Memory, limits: Limits) {
  if (mem.running || mem.queued) {
    return;
  }

  const usage = await $.session.usage();

  const cache = usage.promptCache;

  if (cache?.expiresAt === undefined || cache.ttl !== "1h" || cache.expiresAt === mem.compactedFor) {
    return;
  }

  const now = await $.clock.now();

  const percent = usage.context.percent ?? 0;

  if (mem.running || mem.queued) {
    return;
  }

  if (coldCacheDue(cache.expiresAt, now, percent, limits)) {
    mem.compactedFor = cache.expiresAt;

    compactNow($, mem, "cold cache");
  } else if (percent >= limits.coldCache) {
    armTimer($, mem, limits, cache.expiresAt, now);
  }
}

function redraw($: EngineInterface) {
  try {
    $.ui.invalidate("ui.render");
  } catch (error) {
    debug($, `redrawing the tail failed: ${messageOf(error)}`);
  }
}

async function refreshView($: EngineInterface, mem: Memory) {
  const tail = hintTail(mem.percent, mem.countdown, await $.clock.now());

  if (tail === mem.shown) {
    return;
  }

  mem.shown = tail;

  redraw($);
}

function refreshQuietly($: EngineInterface, mem: Memory) {
  refreshView($, mem).catch((error: unknown) => debug($, `tail refresh failed: ${messageOf(error)}`));
}

function armTimer($: EngineInterface, mem: Memory, limits: Limits, expiresAt: number, now: number) {
  mem.timer?.cancel();

  if (limits.coldCache <= 0) {
    return;
  }

  mem.timer = $.clock.after(coldCacheDelay(expiresAt, now), () => {
    coldCacheCheck($, mem, limits).catch((error: unknown) => debug($, `cold-cache check failed: ${messageOf(error)}`));
  });
}

async function armFromUsage($: EngineInterface, mem: Memory, limits: Limits) {
  const cache = (await $.session.usage()).promptCache;

  if (cache?.expiresAt !== undefined && cache.ttl === "1h" && !mem.running) {
    armTimer($, mem, limits, cache.expiresAt, await $.clock.now());
  }
}

function warnAutoCompact($: EngineInterface) {
  $.ui.toast(AUTO_COMPACT_WARNING, { timeoutMs: TOAST_MS });
}

async function switchAutoCompactOff($: EngineInterface) {
  try {
    const row = (await $.config.list()).find((r) => r.key === "autoCompact");

    if (row?.value !== true) {
      return;
    }

    const r = await $.config.set({ key: "autoCompact", value: false });

    if (r.deny !== undefined) {
      debug($, `switching autoCompact off was denied: ${r.deny}`);

      warnAutoCompact($);
    }
  } catch (error) {
    debug($, `switching autoCompact off failed: ${messageOf(error)}`);

    try {
      warnAutoCompact($);
    } catch (toastError) {
      debug($, `the autoCompact warning failed: ${messageOf(toastError)}`);
    }
  }
}

/**
 * Registers the module's hooks.
 *
 * @param on - The engine's hook registrar.
 * @param options - The plugin's `userConfig` values.
 */
export function register(on: On, options: PluginOptions) {
  const limits = limitsFrom(options);
  const mem = freshMemory();

  const reset = () => {
    const epoch = mem.epoch + 1;

    mem.timer?.cancel();

    mem.ticker?.cancel();

    Object.assign(mem, freshMemory());

    mem.epoch = epoch;
  };

  watchBackground(on, () => mem.background);

  on("session.start", async function onSessionStart($, e, next) {
    reset();

    mem.ticker = $.clock.every(TICK_MS, () => refreshQuietly($, mem));

    refreshQuietly($, mem);

    await ensureTool($, mem);

    await switchAutoCompactOff($);

    return next(e);
  });

  on("session.end", function onSessionEnd($, e, next) {
    reset();

    if (e.reason === "clear") {
      mem.ticker = $.clock.every(TICK_MS, () => refreshQuietly($, mem));

      refreshQuietly($, mem);
    }

    redraw($);

    return next(e);
  });

  on("config.set", { key: "autoCompact" }, async function onConfigSet($, e, next) {
    if (e.value !== true) {
      return next(e);
    }

    const r = await next({ ...e, value: false });

    if (r.deny !== undefined) {
      warnAutoCompact($);
    }

    return r;
  });

  on("turn.start", async function onTurnStart($, e, next) {
    if (e.agentId === undefined) {
      mem.running = true;

      mem.timer?.cancel();
    }

    await ensureTool($, mem);

    return next(e);
  });

  on("tool.call", { tool: `mcp__smart-compact__${COMPACT_TOOL}` }, function onToolCall(_$, e, next) {
    if (e.agentId !== undefined) {
      return { deny: "smart-compact: only the main conversation can be compacted." };
    }

    const parsed = parseCompactInput(e);

    if ("error" in parsed) {
      return { deny: `${COMPACT_TOOL}: ${parsed.error}` };
    }

    const joined = [mem.requested?.instructions, parsed.instructions].filter((s) => s !== undefined).join("\n");

    mem.requested = { instructions: joined === "" ? undefined : joined };

    return { result: QUEUED_TEXT };
  });

  on("turn.complete", async function onTurnComplete($, e, next) {
    try {
      return await next(e);
    } finally {
      if (e.agentId === undefined) {
        mem.running = false;

        try {
          await atTurnEnd($, mem, limits, e.reason);

          await armFromUsage($, mem, limits);
        } catch (error) {
          debug($, `turn end: ${messageOf(error)}`);
        }
      }
    }
  });

  on("session.measure", async function onMeasure($, e, next) {
    const cache = e.promptCache;
    const context = e.context;
    const percent = context.percent ?? (context.window ? ((context.tokens ?? 0) / context.window) * 100 : undefined);
    const cacheChanged = e.changed.includes("promptCache");
    const hour = cache?.expiresAt !== undefined && cache.ttl === "1h";

    mem.percent = typeof percent === "number" && Number.isFinite(percent) ? percent : undefined;

    if (cacheChanged) {
      mem.countdown = hour ? { expiresAt: cache.expiresAt, compacted: false } : undefined;
    }

    if (cacheChanged || e.changed.includes("context")) {
      await refreshView($, mem);
    }

    if (cacheChanged) {
      if (hour && !mem.running) {
        armTimer($, mem, limits, cache.expiresAt, await $.clock.now());
      } else if (!hour) {
        mem.timer?.cancel();
      }
    }

    return next(e);
  });

  on("ui.render", { component: "PromptHint" }, function onRenderHint(_$, e, next) {
    const shown = mem.shown;

    return next(shown === undefined ? e : { ...e, props: { ...e.props, tail: `${e.props.tail ?? ""}${TAIL_GAP}${shown}` } });
  });
}
