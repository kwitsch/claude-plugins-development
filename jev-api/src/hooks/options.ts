import type { Json } from "../shared/basics.js";

/** The env values a call uses, trimmed; undefined when unset or blank. */
export type Env = {
  /** TYPESAFE_API_KEY. */
  key: string | undefined;
  /** TYPESAFE_BASE_URL. */
  base: string | undefined;
  /** JEV_URL. */
  jevUrl: string | undefined;
  /** TYPESAFE_DEFAULT_MODEL. */
  model: string | undefined;
};

/** The plugin's `userConfig` values as the engine passes them to `register`; any value may be missing or invalid. */
export type Options = Partial<Record<string, Json>>;

/** What a call does when its prompt cannot be answered by System One: refuse with the numbers, cut the state, or ask Haiku. */
export const OVERFLOWS = ["error", "truncate", "haiku"] as const;

/** One of {@link OVERFLOWS}. */
export type Overflow = (typeof OVERFLOWS)[number];

/** The overflow mode when neither the call nor the `overflow` option names a valid one. */
export const DEFAULT_OVERFLOW: Overflow = "haiku";
