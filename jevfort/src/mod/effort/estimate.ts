import type { ScoreAnswer } from "../jev/types.js";
import { EFFORT_CUTS, EFFORT_ORDER, effortLevel, isEffort } from "./effort.js";
import type { Effort } from "./effort.js";

/** The model families the estimate knows, cheapest first. */
export type EstimateModel = "haiku" | "sonnet" | "opus" | "fable";

const ESTIMATE_MODELS: ReadonlyArray<EstimateModel> = ["haiku", "sonnet", "opus", "fable"];

const MECHANICAL_FROM = 0.9;

/** What the estimate needs besides the prompt. */
export type EstimateBounds = {
  /** The model family that will run the prompt; it does not change the estimate (the model bias was removed in 0.9.0). */
  model: EstimateModel;
  /** Returned unchanged when Jev is unreachable or gives no effort score. */
  defaultEffort: Effort;
  /** Lowest effort Jev's estimate may give; the answer for a mechanical prompt. */
  minEffort: Effort;
  /** Highest effort Jev's estimate may give. */
  maxEffort: Effort;
};

/**
 * The model family of a model id or bare family name: haiku, sonnet, opus, fable tested in that order, first match wins.
 *
 * @param id - A model id such as `claude-opus-5-5`, or a bare family name.
 * @returns The family, or `undefined` when none matches.
 */
export function modelFamily(id: string) {
  return ESTIMATE_MODELS.find((m) => id.includes(m));
}

/**
 * Whether an effort level lies within the bounds (both ends included).
 *
 * @param level - The effort level.
 * @param range - The bounds.
 * @returns `true` when the level ranks neither below the minimum nor above the maximum.
 */
export function inBandRange(level: Effort, range: { minEffort: Effort; maxEffort: Effort }) {
  const i = EFFORT_ORDER.indexOf(level);

  return i >= EFFORT_ORDER.indexOf(range.minEffort) && i <= EFFORT_ORDER.indexOf(range.maxEffort);
}

/**
 * The effort bounds, when both are effort levels and the minimum does not rank above the maximum.
 *
 * @param min - The lowest effort.
 * @param max - The highest effort.
 * @returns The bounds, or `undefined` when either is no effort level or they are inverted.
 */
export function bounds(min: unknown, max: unknown) {
  if (!isEffort(min) || !isEffort(max) || EFFORT_ORDER.indexOf(min) > EFFORT_ORDER.indexOf(max)) {
    return undefined;
  }

  return { minEffort: min, maxEffort: max };
}

/**
 * The single effort rule of turn-start routing and step effort, in this order: a mechanical prompt (Jev p ≥
 * {@link MECHANICAL_FROM}; d1-2b gives no labelled medium prompt more than 0.86) gets `minEffort`; without a finite score (missing or malformed) `defaultEffort` is
 * returned unclamped (the score's confidence is not checked: the discarded scores were as accurate as the kept ones);
 * otherwise Jev's 0–4 score mapped by {@link effortLevel}, rounded and clamped to
 * `minEffort`..`maxEffort`.
 *
 * @param effort - Jev's effort score answer, `undefined` when missing or Jev was unreachable.
 * @param mechanical - Jev's probability that the prompt is purely mechanical, `undefined` when missing.
 * @param b - The default and the bounds (the model is not used); the bounds must be valid ({@link bounds}).
 * @param cuts - The score cut points of the question that gave the score; the request question's by default.
 * @returns The effort and its source.
 */
export function estimateEffort(effort: ScoreAnswer | undefined, mechanical: number | undefined, b: EstimateBounds, cuts: ReadonlyArray<number> = EFFORT_CUTS) {
  if (mechanical !== undefined && mechanical >= MECHANICAL_FROM) {
    return { effort: b.minEffort, source: "mechanical" };
  }

  if (!effort || !Number.isFinite(effort.score)) {
    return { effort: b.defaultEffort, source: "fallback" };
  }

  const i = Math.round(effortLevel(effort.score, cuts));
  const clamped = Math.min(Math.max(i, EFFORT_ORDER.indexOf(b.minEffort)), EFFORT_ORDER.indexOf(b.maxEffort));

  return { effort: EFFORT_ORDER[clamped], source: "jev" };
}
