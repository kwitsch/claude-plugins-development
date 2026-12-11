/** The sizes, smallest first. */
export const SIZES = ["S", "M", "L", "XL"] as const;

/** One of {@link SIZES}. */
export type Size = (typeof SIZES)[number];

/** The calibrated options of the `choice` question: size to description. Do not reword without re-running the calibration. */
export const OPTIONS: Record<Size, string> = {
  S: "one single edit in one place: a flag, option, label, wording, doc note, config line or tiny fix; no new logic, no new tests",
  M: "a feature, option or fix with new or changed logic and tests, inside one plugin, one concern, a few files",
  L: "a feature, port or refactor with several distinct parts (new module plus callers, tests and docs), a whole plugin, or changes across two to four plugins",
  XL: "repository-wide: build, CI, tooling, shared layer, conventions or architecture, affecting most or all plugins at once",
};

/** The question's instructions. */
export const INSTRUCTIONS = "How large is the work? Pick the smallest option that covers the whole task; when it could be two neighbouring options, pick the larger.";

/** The lowest `probabilities[choice]` of System One's answer that is taken as the size. */
export const MIN_PROBABILITY = 0.5;

/** The question as `mcp__plugin_jev-api_jev__request` takes it. */
export const QUESTION = { type: "choice", instructions: INSTRUCTIONS, criteria: OPTIONS } as const;
