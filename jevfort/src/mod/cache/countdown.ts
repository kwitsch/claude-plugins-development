import type { Step, StepRun } from "../engine/hooks.js";
import type { Io } from "../engine/io.js";
import { messageOf } from "../jev/errors.js";
import { cache } from "../state/cache.js";
import { showMinutes, ui } from "../state/ui.js";
import { turn } from "../state/turn.js";
import { CACHE_TTL, minutesLeft, nextTtl } from "./cache.js";
import { compactDue } from "./compact-due.js";

/**
 * One tick of the countdown: redraws the band when the minute changed and runs `/compact` once per cache period when due.
 *
 * @param io - The engine.
 * @param autoCompactPercent - The fill percent from which an idle chat compacts; 0 turns it off.
 */
export async function cacheTick(io: Io, autoCompactPercent: number) {
  if (cache.expires <= 0 && ui.shownMinutes === null) {
    return;
  }

  const expires = cache.expires;

  const now = await io.now();

  if (cache.expires !== expires) {
    return;
  }

  const minutes = minutesLeft(expires, now);

  showMinutes(io, minutes);

  if (turn.running || autoCompactPercent <= 0 || !compactDue(expires, now, cache.ttl) || cache.compacted) {
    return;
  }

  const percent = (await io.usage()).context.percent ?? 0;

  if (!Number.isFinite(percent) || percent < autoCompactPercent || cache.compacted || turn.running || cache.expires !== expires) {
    return;
  }

  cache.compacted = true;

  const ran = await io.compact().then(() => true, () => false);

  if (ran && !turn.running && cache.expires === expires) {
    cache.expires = 0;

    showMinutes(io, null);
  }
}

/**
 * Passes a step's chunks and, for a main-loop response with usage, starts the countdown.
 *
 * @param io - The engine.
 * @param original - The step.
 * @param run - The rest of the chain's stream.
 * @returns The stream's result.
 */
export async function* cacheWatch(io: Io, original: Step, run: StepRun) {
  const result = yield* run;

  if (original.agentId === undefined && result?.usage) {
    try {
      const now = await io.now();

      cache.ttl = nextTtl(result.usage, cache.ttl, cache.lastResponseAt === undefined ? undefined : now - cache.lastResponseAt);

      cache.lastResponseAt = now;

      cache.expires = now + CACHE_TTL[cache.ttl];

      cache.compacted = false;

      showMinutes(io, minutesLeft(cache.expires, now));
    } catch (error) {
      io.log(`cache countdown failed: ${messageOf(error)}`);
    }
  }

  return result;
}
