import type { Limits } from "./limits.js";
import { turnEndTrigger } from "./policy.js";

const MAX_HOLDS = 5;

/** What the stop check remembers. */
export type StopState = {
  isHeadless: boolean;
  /** A compaction was asked for and is not over yet. */
  queued: boolean;
  /** The conversation has to be continued once the compaction is over. */
  owesFollowUp: boolean;
  requested: { instructions: string | undefined } | undefined;
  /** A turn was stopped and has not ended yet. */
  stopPending: boolean;
  // WARNING: stays set after a stop until the fill was seen below that limit, so that a compaction without effect cannot cause a stop loop.
  stoppedAt: "hard" | "weak" | undefined;
  holds: number;
};

/**
 * The state without any stop.
 *
 * @returns The fresh state.
 */
export const freshStopState = () => {
  const fresh: StopState = { isHeadless: false, queued: false, owesFollowUp: false, requested: undefined, stopPending: false, stoppedAt: undefined, holds: 0 };

  return fresh;
};

/**
 * Whether a step must be ended again because a compaction is still to come: a Stop hook kept the stopped turn going, or,
 * in a headless run, another prompt was served before the queued `/compact`.
 *
 * @param st - The state; a hold is counted and the continue prompt becomes due.
 * @returns Whether to end the turn without a model request.
 */
export function holdsTurn(st: StopState) {
  if (!st.stopPending && !(st.isHeadless && st.queued)) {
    st.holds = 0;

    return false;
  }

  if (st.holds >= MAX_HOLDS) {
    return false;
  }

  st.holds++;

  if (st.queued) {
    st.owesFollowUp = true;
  }

  return true;
}

/**
 * Whether a main-loop step must not reach the model because the context is too full. The hard limit counts at every
 * step. The weak one counts at a turn end; a headless run catches up on it at the first step of its next turn, because a
 * compaction behind the last answer would leave the run with an empty result.
 *
 * @param st - The state; a stop is recorded and requests a compaction.
 * @param percent - The context fill, 0 when unknown.
 * @param limits - The thresholds.
 * @param index - The step's index in its turn.
 * @returns Whether to end the turn without a model request.
 */
export function stopsTurn(st: StopState, percent: number, limits: Limits, index: number) {
  const trigger = turnEndTrigger(percent, limits);

  // WARNING: 0 means "no figure yet" (also right after a compaction), which does not prove the fill went down.
  if (percent > 0 && (trigger === undefined || (trigger === "weak" && st.stoppedAt === "hard"))) {
    st.stoppedAt = undefined;
  }

  const isDue = trigger === "hard" || (trigger === "weak" && st.isHeadless && index === 0);

  if (!isDue || st.stoppedAt === trigger) {
    return false;
  }

  st.stoppedAt = trigger;

  st.stopPending = true;

  st.requested ??= { instructions: undefined };

  return true;
}
