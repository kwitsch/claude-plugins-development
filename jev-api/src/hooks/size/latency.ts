/**
 * System One's latency in ms for a prompt of `t` tokens: `LATENCY_LINEAR_MS * t + LATENCY_QUADRATIC_MS * t^2`, times
 * {@link LATENCY_MARGIN}. Measured live 2026-11-14 for model `d1-3b` on an idle endpoint (4k tokens 2.9 s, 16k 15 s, 28k 35 s,
 * 32767 tokens 42 s; held-out points within 0.9 to 1.3 of the fit).
 */
export const LATENCY_LINEAR_MS = 0.7;

/** The quadratic term of the latency model, see {@link LATENCY_LINEAR_MS}. */
export const LATENCY_QUADRATIC_MS = 1.8e-5;

/** The safety factor of the latency model: the measured spread was up to 1.31. */
export const LATENCY_MARGIN = 1.3;

/** The smallest token budget a timeout gives: the budget never shrinks below this, so a probe-sized timeout does not refuse prompts of this size or smaller. */
export const MIN_BUDGET_TOKENS = 1000;

/**
 * The tokens a timeout allows: the positive root of the latency model (see {@link LATENCY_LINEAR_MS}), at least {@link MIN_BUDGET_TOKENS}.
 *
 * @param timeoutMs - The request timeout in milliseconds.
 * @returns Whole tokens.
 */
export function timeBudgetTokens(timeoutMs: number) {
  const a = LATENCY_LINEAR_MS * LATENCY_MARGIN;
  const b = LATENCY_QUADRATIC_MS * LATENCY_MARGIN;

  return Math.max(MIN_BUDGET_TOKENS, Math.floor((-a + Math.sqrt(a * a + 4 * b * timeoutMs)) / (2 * b)));
}
