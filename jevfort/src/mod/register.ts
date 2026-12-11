import type { EngineInterface as Engine, Register } from "claude-code";
import { pickAgentType, recordOffer } from "./agents/route.js";
import { cacheColor, cacheLabel } from "./cache/cache.js";
import { cacheTick } from "./cache/countdown.js";
import { levelStyle } from "./band/style.js";
import { blockSkill } from "./candidates/offerable.js";
import { contextCompact } from "./compact/context-compact.js";
import { EFFORT_ORDER } from "./effort/effort.js";
import { inBandRange } from "./effort/estimate.js";
import type { Io } from "./engine/io.js";
import { messageOf } from "./jev/errors.js";
import { jevApply, jevMissing } from "./jev/readiness.js";
import { JEV_REQUEST } from "./jev/tools.js";
import { cache, resetCache } from "./state/cache.js";
import { readConfig } from "./state/config.js";
import { forgetConversation, newSession } from "./state/session.js";
import { dropTurnReads, turn } from "./state/turn.js";
import { ui } from "./state/ui.js";
import { checkVerdict } from "./steps/check.js";
import { runTurnStep } from "./steps/turn-step.js";

const CACHE_TICK_MS = 15_000;

function ioOf($: Engine) {
  const io: Io = {
    now: () => $.clock.now(),
    after: (ms, fn) => $.clock.after(ms, fn),
    jevEnv: () => Promise.all([$.env.get("TYPESAFE_API_KEY"), $.env.get("TYPESAFE_BASE_URL"), $.env.get("JEV_URL")]),
    tmpEnv: () => Promise.all([$.env.get("CLAUDE_CODE_TMPDIR"), $.env.get("TMPDIR")]),
    sessionId: () => $.session.id(),
    cwd: () => $.session.cwd(),
    messages: async (agentId) => $.session.messages(agentId ? { agentId } : {}),
    usage: () => $.session.usage(),
    tools: () => $.tool.list(),
    commands: () => $.command.list(),
    request: (state, questions, timeoutS) => $.tool.call({ tool: JEV_REQUEST, state, questions: [...questions], timeout: timeoutS }),
    complete: (request) => $.model.complete(request),
    storeNames: async (key) => {
      const v = await $.store.get(key);

      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    },
    storeSet: async (key, names) => {
      await $.store.set(key, [...names]);
    },
    exists: (path) => $.fs.exists(path),
    read: (path) => $.fs.read(path),
    stat: (path) => $.fs.stat(path),
    compact: async () => {
      await $.command.run({ command: "compact", args: "" });
    },
    invalidate: () => {
      try {
        $.ui.invalidate("ui.render");

        return true;
      } catch {
        return false;
      }
    },
    log: (text) => {
      try {
        $.ui.log(text, { to: "debug" });

        return true;
      } catch {
        return false;
      }
    },
  };

  return io;
}

/**
 * Module entry point called by the engine.
 *
 * @param on - Registers a hook for an event.
 * @param options - The manifest's `userConfig` values.
 */
export const register: Register = (on, options) => {
  const cfg = readConfig(options);
  const ses = newSession();

  on("ui.render", { component: "AbovePrompt" }, async function onRenderBand($, e, next) {
    const effortRow = cfg.routing && ui.jevState === "";
    const { shownMinutes } = ui;

    if (e.props.hasSurvey || (!effortRow && shownMinutes === null)) {
      return next(e);
    }

    const { Box, Text, Button } = $.ui.resolve(e);
    const color = shownMinutes === null ? undefined : cacheColor(shownMinutes);
    const countdown = shownMinutes === null ? [] : [Text({ ...(color ? { color } : { dimColor: true }), children: [` ${cacheLabel(shownMinutes)}`] })];

    if (!effortRow) {
      return Box({ flexDirection: "column", children: [Box({ flexDirection: "row", children: countdown }), await next(e)] });
    }

    const { band } = ses;

    return Box({
      flexDirection: "row",
      children: [
        ...EFFORT_ORDER.filter((level) => inBandRange(level, cfg.effortRange) || level === band.configured || level === band.chosen).map((level) => {
          return Text({ ...levelStyle(level, band), children: [`${level} `] });
        }),
        Button({
          key: "auto",
          label: `Jevfort ${ses.autoOff ? "✖️" : "✔️"}`,
          onPress: () => {
            ses.autoOff = !ses.autoOff;

            if (!ioOf($).invalidate()) {
              ui.bandStale = true;
            }
          },
        }),
        ...countdown,
      ],
    });
  });

  if (cfg.agentTypes) {
    on("agent.offer", async function onAgentOffer($, e, next) {
      if ((await jevMissing(ioOf($))).length) {
        return next(e);
      }

      const r = await next(e);

      recordOffer(ses.offered, ses.agentTurn, e, r);

      return r;
    });

    on("tool.call", { tool: "Agent" }, async function onAgentCall($, e, next) {
      const io = ioOf($);

      if ((await jevMissing(io)).length) {
        return next(e);
      }

      const type = await pickAgentType(io, ses.offered, e);

      return type === undefined ? next(e) : next({ ...e, subagent_type: type });
    });
  }

  on("session.start", async function onSessionStart($, e, next) {
    const io = ioOf($);

    forgetConversation(ses);

    resetCache(io);

    ui.jevState = undefined;

    ui.bandStale = false;

    cache.timer?.cancel();

    cache.timer = $.clock.every(CACHE_TICK_MS, () => void cacheTick(io, cfg.autoCompactPercent).catch((error: unknown) => io.log(`cache tick failed: ${messageOf(error)}`)));

    const result = await next(e);

    dropTurnReads();

    jevApply(io, await jevMissing(io));

    turn.readBetween = false;

    turn.toolListing = undefined;

    return result;
  });

  on("session.end", async function onSessionEnd($, e, next) {
    forgetConversation(ses);

    resetCache(ioOf($));

    return next(e);
  });

  on("turn.complete", async function onTurnComplete($, e, next) {
    const io = ioOf($);
    const failed = (error: unknown) => io.log(`context compaction failed: ${messageOf(error)}`);

    if (e.agentId === undefined) {
      turn.running = false;

      ses.agentTurn += 1;
    }

    ses.turns.delete(e.turnId);

    const missing = await jevMissing(io);

    if (!turn.running) {
      dropTurnReads();
    }

    if (missing.length) {
      await contextCompact(io, e, false, cfg.taskCompactPercent, cfg.forceCompactPercent).catch(failed);

      return next(e);
    }

    await contextCompact(io, e, true, cfg.taskCompactPercent, cfg.forceCompactPercent).catch(failed);

    if (!turn.running) {
      dropTurnReads();
    }

    return next(e);
  });

  on("tool.call", async function onToolCall($, e, next) {
    const io = ioOf($);

    if ((await jevMissing(io)).length) {
      return next(e);
    }

    const result = await next(e);

    if (e.tool_use_id && ses.ownCalls.has(e.tool_use_id)) {
      const isError = result.deny !== undefined || result.isError === true;

      ses.ownCalls.delete(e.tool_use_id);

      if (isError && e.tool === "Skill" && typeof e.skill === "string") {
        await blockSkill(io, e.skill);
      }
    }

    return result;
  });

  on("turn.step", async function* onTurnStep($, e, rawNext) {
    return yield* runTurnStep(ioOf($), cfg, ses, e, rawNext);
  });

  on("tool.check", async function onToolCheck($, e, next) {
    const io = ioOf($);

    if ((await jevMissing(io)).length) {
      return next(e);
    }

    return checkVerdict(io, ses, e, await next(e), next.origin?.plugin);
  });
};
