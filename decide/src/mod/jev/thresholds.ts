/** The thresholds on jev's probabilities that hold for one model. */
export type Thresholds = {
  /** Tier 0 takes jev's pick only at or above this top probability. */
  decideTop: number;
  /** At or above this probability the paragraph check (`noul`) makes the answer an open decision. */
  noulOpen: number;
};

const D1_2B: Thresholds = { decideTop: 0.85, noulOpen: 0.7 };

const INITIAL: Thresholds = { decideTop: 0.8, noulOpen: 0.5 };

const MODELS: ReadonlyMap<string, Thresholds> = new Map([
  ["d1-2b", D1_2B],
  ["d1-3b", INITIAL],
  ["claude-haiku-5-5", INITIAL],
]);

/**
 * The thresholds of the model that answered. A new model gets its own entry, measured with `scripts/calibrate.ts`; the
 * entries of `d1-3b` and the Haiku fallback were never measured. A model without an entry gets those of `d1-2b`, which
 * decide less on their own.
 *
 * @param model - The model name in jev-api's answer, undefined when it named none.
 * @returns The thresholds and whether the model has an entry.
 */
export function thresholdsOf(model: string | undefined) {
  const own = model === undefined ? undefined : MODELS.get(model);

  return { ...(own ?? D1_2B), known: own !== undefined };
}
