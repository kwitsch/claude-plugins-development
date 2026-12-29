import type { Limits } from "./limits.js";
import { turnEndTrigger } from "./policy.js";

const MAX_HOLDS = 5;

/** What the hard limit's check in an interactive session remembers. */
export type StopState = {
  requested: { instructions: string | undefined } | undefined;
  /** A turn was stopped and has not ended yet. */
  stopPending: boolean;
  // WARNING: stays set after a stop until the fill was seen below the limit, so that a compaction without effect cannot cause a stop loop.
  hardStopped: boolean;
  holds: number;
};

/**
 * The state without any stop.
 *
 * @returns The fresh state.
 */
export const freshStopState = () => {
  const fresh: StopState = { requested: undefined, stopPending: false, hardStopped: false, holds: 0 };

  return fresh;
};

/**
 * Whether a main-loop step must not reach the model because the hard limit is reached. A stopped turn that a Stop hook
 * keeps going is stopped again, a few times at most.
 *
 * @param st - The state; a stop is recorded and requests a compaction.
 * @param percent - The context fill, 0 when unknown.
 * @param limits - The thresholds.
 * @returns Whether to end the turn without a model request.
 */
export function stopsTurn(st: StopState, percent: number, limits: Limits) {
  if (st.stopPending) {
    st.holds++;

    return st.holds <= MAX_HOLDS;
  }

  if (turnEndTrigger(percent, limits) !== "hard") {
    // WARNING: 0 means "no figure yet" (also right after a compaction), which does not prove the fill went down.
    if (percent > 0) {
      st.hardStopped = false;
    }

    return false;
  }

  if (st.hardStopped) {
    return false;
  }

  st.hardStopped = true;

  st.stopPending = true;

  st.holds = 0;

  st.requested ??= { instructions: undefined };

  return true;
}
