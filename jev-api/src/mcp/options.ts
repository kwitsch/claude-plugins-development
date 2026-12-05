/** What a call does when its prompt cannot be answered by System One: refuse with the numbers, cut the state, or ask Haiku. */
export const OVERFLOWS = ["error", "truncate", "haiku"] as const;

/** One of {@link OVERFLOWS}. */
export type Overflow = (typeof OVERFLOWS)[number];

/** The overflow mode when the call names none; only the call's own `overflow` input overrides it. */
export const DEFAULT_OVERFLOW: Overflow = "haiku";

/** The most characters of a state handed to Haiku: its window (200k tokens) at the worst one token per UTF-16 unit. */
export const HAIKU_MAX_CHARS = 150_000;
