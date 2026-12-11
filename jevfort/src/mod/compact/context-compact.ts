import { taskEndQuestion } from "../candidates/actions.js";
import { clip, summarize } from "../context/context.js";
import { readTurn } from "../context/read.js";
import type { TurnEnd } from "../engine/hooks.js";
import type { Io } from "../engine/io.js";
import { noul } from "../jev/answers.js";
import { askJev } from "../jev/ask.js";
import { cache } from "../state/cache.js";

async function fillPercent(io: Io) {
  const reported = (await io.usage().catch(() => undefined))?.context.percent ?? 0;

  return Number.isFinite(reported) ? reported : 0;
}

/**
 * Compacts the chat at a turn end when its context is full: forced from `forcePercent`, or from `fromPercent` when Jev says the task ended.
 *
 * @param io - The engine.
 * @param e - The turn end.
 * @param ready - False while jev-api is missing: no question is asked then.
 * @param fromPercent - The fill percent from which a finished task compacts; 0 turns it off.
 * @param forcePercent - The fill percent that compacts without a question; 0 turns it off.
 */
export async function contextCompact(io: Io, e: TurnEnd, ready: boolean, fromPercent: number, forcePercent: number) {
  if (e.agentId !== undefined || cache.compactQueued || (fromPercent <= 0 && forcePercent <= 0)) {
    return;
  }

  const percent = await fillPercent(io);

  const forced = forcePercent > 0 && percent >= forcePercent;

  if (!forced && (fromPercent <= 0 || percent < fromPercent || !ready || e.reason !== "answer")) {
    return;
  }

  if (!forced) {
    const ctx = await readTurn(io);

    if (!ctx) {
      return;
    }

    const r = await askJev(io, { request: clip(ctx.request, 3000), final_message: clip(e.answer ?? "", 2000), recent: summarize(ctx.steps) }, { end: taskEndQuestion });

    if (!r.ok) {
      return;
    }

    const end = noul(r.answers, "end");

    if (end === undefined || end < 0.5) {
      return;
    }
  }

  if (cache.compactQueued) {
    return;
  }

  cache.compactQueued = true;

  io.compact().then(() => {
    cache.compactQueued = false;
  }, () => {
    cache.compactQueued = false;
  });
}
