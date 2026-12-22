/** A thinking-effort level. */
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** The effort levels, lowest first. */
export const EFFORT_ORDER: Array<Effort> = ["low", "medium", "high", "xhigh", "max"];

/**
 * Whether a value is one of the effort levels.
 *
 * @param v - The value.
 * @returns Whether it is an {@link Effort}.
 */
export function isEffort(v: unknown): v is Effort {
  return (EFFORT_ORDER as ReadonlyArray<unknown>).includes(v);
}

/**
 * Score cut points between low|medium|high|xhigh|max, on the probability-weighted level. Fitted with `scripts/calibrate.ts` on 60
 * labelled prompts in two request shapes (2026-12-22, d1-2b): 92% on the right level, 89% held out.
 */
export const EFFORT_CUTS = [1.07, 2.18, 2.99, 3.43] as const;

/**
 * Score cut points of the step-effort question (`stepEffortQuestion`), which scores a delta of steps and not a
 * request: it lands lower than the request question. Fitted with `scripts/calibrate.ts` on 32 labelled deltas (2026-12-22,
 * d1-2b): 81% on the right level, about 70% held out, never off by more than one. The last one (xhigh|max) is provisional, the
 * corpus has no max delta.
 */
export const STEP_EFFORT_CUTS = [1, 1.4, 1.78, 3.1] as const;

/**
 * Maps Jev's 0–4 effort score onto the level scale piecewise linearly, so that `Math.round` of the result gives the
 * calibrated level: the cuts land on 0.5 / 1.5 / 2.5 / 3.5. There is no model bias: the level is the same for every model.
 *
 * @param score - Jev's effort score; clamped to 0..4.
 * @param cuts - The score cut points of the question that gave the score; the request question's by default.
 * @returns The position on the level scale, 0..4.
 */
export function effortLevel(score: number, cuts: ReadonlyArray<number> = EFFORT_CUTS) {
  const x = [0, ...cuts, 4];
  const y = [0, ...cuts.map((_, i) => i + 0.5), 4];
  const s = Math.min(Math.max(score, 0), 4);
  const i = Math.max(1, x.findIndex((v) => s <= v));

  return y[i - 1] + ((s - x[i - 1]) / (x[i] - x[i - 1])) * (y[i] - y[i - 1]);
}
