import type { EngineInterface, On, PluginOptions } from "claude-code";
import { cacheText } from "./countdown.js";
import { limitsFrom } from "./limits.js";
import type { Limits } from "./limits.js";
import { freshMemory } from "./memory.js";
import type { Memory } from "./memory.js";
import { coldCacheDelay, coldCacheDue, turnEndTrigger } from "./policy.js";
import { stopsTurn } from "./stop.js";
import { AUTO_COMPACT_WARNING, CONTINUE_AFTER_COMPACT, FOLLOW_UP_WARNING, HARD_STOP_TEXT, HEADLESS_QUEUED_TEXT, QUEUED_TEXT } from "./texts.js";
import { COMPACT_SPEC, COMPACT_TOOL, parseCompactInput } from "./tool.js";
import { sendCache } from "./widget.js";

const TOAST_MS = 10_000;

const TICK_MS = 15_000;

const NOW_PERCENT = 1;

const MAX_WINDOW = "1000000";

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

function followUpFailed($: EngineInterface, why: string) {
  debug($, `the follow-up prompt failed: ${why}`);

  $.ui.toast(FOLLOW_UP_WARNING, { timeoutMs: TOAST_MS });
}

function sendFollowUp($: EngineInterface) {
  // WARNING: not awaited, a default prompt.submit resolves only once the session is idle.
  void $.prompt
    .submit({ text: CONTINUE_AFTER_COMPACT })
    .then((r) => {
      if (r.drop !== undefined) {
        followUpFailed($, r.drop);
      }
    })
    .catch((error: unknown) => followUpFailed($, messageOf(error)));
}

async function setAutoCompact($: EngineInterface, mem: Memory, percent: number) {
  if (mem.autoAt === percent) {
    return true;
  }

  mem.autoAt = percent;

  try {
    // WARNING: both variables act on this process only, but its children inherit them: every session sets or unsets both.
    const off = await $.env.set("DISABLE_AUTO_COMPACT", percent > 0 ? undefined : "1");

    const at = await $.env.set("CLAUDE_AUTOCOMPACT_PCT_OVERRIDE", percent > 0 ? String(percent) : undefined);

    const deny = off.deny ?? at.deny;

    if (deny !== undefined) {
      throw new Error(deny);
    }

    return true;
  } catch (error) {
    mem.autoAt = undefined;

    debug($, `setting the auto-compact limit to ${percent} failed: ${messageOf(error)}`);

    if (!mem.isHeadless) {
      $.ui.toast(AUTO_COMPACT_WARNING, { timeoutMs: TOAST_MS });
    }

    return false;
  }
}

// WARNING: the limit acts on subagents too, so it stays at the hard limit until the last of them has ended.
async function setNextLimit($: EngineInterface, mem: Memory, limits: Limits, percent: number) {
  mem.nextAt = percent;

  return setAutoCompact($, mem, mem.agents.size > 0 ? limits.hardLimit : percent);
}

function compactNow($: EngineInterface, mem: Memory, why: string, instructions?: string, continues = false) {
  mem.owesFollowUp ||= continues;

  if (mem.queued) {
    return;
  }

  const epoch = mem.epoch;

  mem.queued = true;

  const work = $.session
    .compact(instructions === undefined ? undefined : { instructions })
    .then((r) => {
      if (r.skip !== undefined) {
        debug($, `compaction (${why}) skipped: ${r.skip}`);
      } else {
        if (mem.countdown !== undefined) {
          mem.countdown.compacted = true;
        }

        refreshQuietly($, mem);
      }
    })
    .catch((error: unknown) => debug($, `compaction (${why}) failed: ${messageOf(error)}`))
    .finally(() => {
      // WARNING: after a /clear the continue prompt would land in the new conversation.
      if (mem.epoch !== epoch) {
        return;
      }

      const continuesNow = mem.owesFollowUp;

      mem.queued = false;

      mem.owesFollowUp = false;

      if (continuesNow) {
        sendFollowUp($);
      }
    });

  $.session.waitUntil(work, { label: "smart-compact" });
}

const betweenTurns = (limits: Limits) => (limits.weakLimit > 0 ? limits.weakLimit : limits.hardLimit);

async function atTurnEnd($: EngineInterface, mem: Memory, limits: Limits, reason: string) {
  // WARNING: a compaction behind the last answer would empty a headless run's result; from here on the next turn's first request compacts.
  if (mem.isHeadless) {
    // WARNING: a compact call that ended the turn has not been served yet.
    if (mem.nextAt !== NOW_PERCENT) {
      await setNextLimit($, mem, limits, betweenTurns(limits));
    }

    return;
  }

  const request = mem.requested;

  mem.requested = undefined;

  mem.stopPending = false;

  if (reason !== "answer") {
    // WARNING: no compaction ran, so the next turn must be checked against the hard limit again.
    mem.hardStopped = false;

    return;
  }

  if (request !== undefined) {
    compactNow($, mem, "requested", request.instructions, true);

    return;
  }

  const trigger = turnEndTrigger(await fillPercent($), limits);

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

    if (mem.isHeadless) {
      await setNextLimit($, mem, limits, limits.coldCache);
    } else {
      compactNow($, mem, "cold cache");
    }
  } else if (percent >= limits.coldCache) {
    armTimer($, mem, limits, cache.expiresAt, now);
  }
}

async function refreshView($: EngineInterface, mem: Memory) {
  try {
    await sendCache(mem, cacheText(mem.countdown, await $.clock.now()), { send: (input) => $.tool.call(input), log: (text) => debug($, text) });
  } catch (error) {
    debug($, `cache widget refresh failed: ${messageOf(error)}`);
  }
}

function refreshQuietly($: EngineInterface, mem: Memory) {
  refreshView($, mem).catch((error: unknown) => debug($, `cache widget refresh failed: ${messageOf(error)}`));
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

// WARNING: models with a 200K window ignore the percentage unless a window is set; the engine caps it at the model's own.
async function ensureWindow($: EngineInterface, mem: Memory) {
  try {
    const { autoCompactWindow, modelSettings } = await $.settings.read();

    const isChosen = autoCompactWindow !== undefined || JSON.stringify(modelSettings ?? {}).includes("autoCompactWindow");

    if (isChosen || (await $.env.get("CLAUDE_CODE_AUTO_COMPACT_WINDOW")) !== undefined) {
      return;
    }

    const r = await $.env.set("CLAUDE_CODE_AUTO_COMPACT_WINDOW", MAX_WINDOW);

    if (r.deny === undefined) {
      mem.ownsWindow = true;
    } else {
      debug($, `setting the auto-compact window was denied: ${r.deny}`);
    }
  } catch (error) {
    debug($, `setting the auto-compact window failed: ${messageOf(error)}`);
  }
}

async function releaseAutoCompact($: EngineInterface, ownsWindow: boolean) {
  try {
    if (ownsWindow) {
      await $.env.set("CLAUDE_CODE_AUTO_COMPACT_WINDOW", undefined);
    }

    await $.env.set("DISABLE_AUTO_COMPACT", undefined);

    await $.env.set("CLAUDE_AUTOCOMPACT_PCT_OVERRIDE", undefined);
  } catch (error) {
    debug($, `giving auto-compact back failed: ${messageOf(error)}`);
  }
}

async function allowAutoCompact($: EngineInterface) {
  try {
    const row = (await $.config.list()).find((r) => r.key === "autoCompact");

    if (row?.value !== false) {
      return;
    }

    const r = await $.config.set({ key: "autoCompact", value: true });

    if (r.deny !== undefined) {
      debug($, `switching autoCompact on was denied: ${r.deny}`);
    }
  } catch (error) {
    debug($, `switching autoCompact on failed: ${messageOf(error)}`);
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
    // WARNING: a /clear may raise no new session.start, so isHeadless must survive it.
    const { isHeadless, autoAt, ownsWindow } = mem;
    const epoch = mem.epoch + 1;

    mem.timer?.cancel();

    mem.ticker?.cancel();

    Object.assign(mem, freshMemory());

    mem.epoch = epoch;

    mem.isHeadless = isHeadless;

    mem.autoAt = autoAt;

    mem.ownsWindow = ownsWindow;
  };

  on("session.start", async function onSessionStart($, e, next) {
    reset();

    mem.isHeadless = e.isInteractive === false;

    mem.ticker = $.clock.every(TICK_MS, () => refreshQuietly($, mem));

    await ensureTool($, mem);

    await refreshView($, mem);

    if (mem.isHeadless) {
      if (betweenTurns(limits) > 0) {
        await allowAutoCompact($);

        await ensureWindow($, mem);
      }

      await setNextLimit($, mem, limits, betweenTurns(limits));
    } else {
      await setAutoCompact($, mem, 0);
    }

    return next(e);
  });

  on("session.end", async function onSessionEnd($, e, next) {
    const { ownsWindow } = mem;

    reset();

    if (e.reason === "unload") {
      await releaseAutoCompact($, ownsWindow);
    }

    if (e.reason === "clear") {
      mem.ticker = $.clock.every(TICK_MS, () => refreshQuietly($, mem));

      await refreshView($, mem);
    }

    return next(e);
  });

  on("turn.start", async function onTurnStart($, e, next) {
    if (e.agentId === undefined) {
      mem.running = true;

      mem.timer?.cancel();
    } else if (mem.isHeadless) {
      mem.agents.add(e.agentId);

      await setNextLimit($, mem, limits, mem.nextAt);
    }

    await ensureTool($, mem);

    return next(e);
  });

  on("turn.step", async function* onTurnStep($, e, next) {
    let stops = false;

    if (e.agentId === undefined) {
      try {
        if (mem.isHeadless) {
          await setNextLimit($, mem, limits, limits.hardLimit);
        } else {
          stops = stopsTurn(mem, await fillPercent($), limits);
        }
      } catch (error) {
        debug($, `limit check failed: ${messageOf(error)}`);
      }
    }

    if (!stops) {
      return yield* next(e);
    }

    // WARNING: the engine rejects a compaction while a turn runs, so the step is answered without a model request: the turn ends, and its end compacts and continues.
    yield { kind: "text", index: 0, text: HARD_STOP_TEXT };

    yield { kind: "stop", stopReason: "end_turn", usage: null };

    return { turnId: e.turnId, index: e.index, answer: HARD_STOP_TEXT, toolUses: [], stopReason: "end_turn", usage: null };
  });

  on("tool.call", { tool: `mcp__smart-compact__${COMPACT_TOOL}` }, async function onToolCall($, e, next) {
    if (e.agentId !== undefined) {
      return { deny: "smart-compact: only the main conversation can be compacted." };
    }

    const parsed = parseCompactInput(e);

    if ("error" in parsed) {
      return { deny: `${COMPACT_TOOL}: ${parsed.error}` };
    }

    // WARNING: a headless run cannot hand instructions to the built-in auto-compact.
    if (mem.isHeadless) {
      return (await setNextLimit($, mem, limits, NOW_PERCENT)) ? { result: HEADLESS_QUEUED_TEXT } : { deny: "smart-compact: the compaction could not be arranged in this session." };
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
      } else if (mem.agents.delete(e.agentId)) {
        await setNextLimit($, mem, limits, mem.nextAt);
      }
    }
  });

  on("session.measure", async function onMeasure($, e, next) {
    const cache = e.promptCache;
    const cacheChanged = e.changed.includes("promptCache");
    const hour = cache?.expiresAt !== undefined && cache.ttl === "1h";

    if (cacheChanged) {
      mem.countdown = hour ? { expiresAt: cache.expiresAt, compacted: false } : undefined;

      await refreshView($, mem);

      if (hour && !mem.running) {
        armTimer($, mem, limits, cache.expiresAt, await $.clock.now());
      } else if (!hour) {
        mem.timer?.cancel();
      }
    }

    return next(e);
  });
}
