import { MAX_PAUSE_MS, PAUSE_MS } from "./timeouts.js";

/** Why and until when Jev requests are paused after a timeout. */
type Pause = { until: number; ms: number; at: number; error: string };

/** The module-level pause: a timeout stops all Jev requests for `PAUSE_MS`, doubling per further timeout up to `MAX_PAUSE_MS`. */
export const jevPause: Pause = { until: 0, ms: 0, at: 0, error: "" };

/**
 * Starts or extends the pause after a timeout (a fast failure costs nothing).
 *
 * @param startedAt - When the timed-out request started.
 * @param budgetMs - Its budget.
 * @param error - The error text kept for the next refusal.
 */
export function pauseAfterTimeout(startedAt: number, budgetMs: number, error: string) {
  if (startedAt < jevPause.until) {
    return;
  }

  jevPause.ms = jevPause.ms ? Math.min(jevPause.ms * 2, MAX_PAUSE_MS) : PAUSE_MS;
  jevPause.until = startedAt + budgetMs + jevPause.ms;
  jevPause.at = startedAt;
  jevPause.error = error;
}
