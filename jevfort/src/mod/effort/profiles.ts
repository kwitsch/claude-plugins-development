/** The cut points and thresholds that hold for one model behind Jev. */
export type Profile = {
  /** Score cut points between low|medium|high|xhigh|max of the request question. */
  effortCuts: ReadonlyArray<number>;
  /** The same of the step question, which scores a delta of steps and lands lower. The last one is provisional: the corpus has no max delta. */
  stepCuts: ReadonlyArray<number>;
  /** From this probability on a prompt counts as purely mechanical. */
  mechanicalFrom: number;
  /** The least probability that one read-only action answers the whole prompt. */
  singleAction: number;
};

const D1_3B: Profile = { effortCuts: [1.05, 1.9, 2.5, 3.1], stepCuts: [0.45, 1.2, 1.95, 3.1], mechanicalFrom: 0.95, singleAction: 0.8 };
const D1_2B: Profile = { effortCuts: [1.07, 2.18, 2.99, 3.43], stepCuts: [1, 1.4, 1.78, 3.1], mechanicalFrom: 0.9, singleAction: 0.9 };

const PROFILES: ReadonlyMap<string, Profile> = new Map([
  ["d1-3b", D1_3B],
  ["d1-2b", D1_2B],
  ["claude-haiku-5-5", D1_3B],
]);

const UNCALIBRATED: Profile = { ...D1_2B, singleAction: Number.POSITIVE_INFINITY };

/**
 * The profile of the model that answered. A new model gets its own entry, measured with `scripts/calibrate.ts`; jev-api
 * calibrates its Haiku fallback toward `d1-3b`. A model without an entry is read with the `d1-2b` values but never
 * bypasses: a wrong effort costs little, a wrong bypass skips Claude.
 *
 * @param model - The model name in jev-api's answer, undefined when it named none.
 * @returns The profile and a note for the debug log, empty for a calibrated model.
 */
export function profileOf(model: string | undefined) {
  const profile = model === undefined ? undefined : PROFILES.get(model);

  return profile ? { profile, note: "" } : { profile: UNCALIBRATED, note: ` · model ${model ?? "unknown"} not calibrated, bypass off` };
}
