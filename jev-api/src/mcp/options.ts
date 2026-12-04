/** What a call does when its prompt cannot be answered by System One: refuse with the numbers, cut the state, or ask Haiku. */
export const OVERFLOWS = ["error", "truncate", "haiku"] as const;

/** One of {@link OVERFLOWS}. */
export type Overflow = (typeof OVERFLOWS)[number];

/** The overflow mode when the call names none; only the call's own `overflow` input overrides it. */
export const DEFAULT_OVERFLOW: Overflow = "haiku";
