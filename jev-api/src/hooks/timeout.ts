/** How long one request may take, in seconds, when neither the call's `timeout` nor the `timeout` option is valid. */
export const DEFAULT_TIMEOUT_S = 20;

/**
 * The longest timeout in seconds; a longer one counts as this. The engine ends one `$.http.fetch` after 30 s itself,
 * and a delay past 2^31-1 ms would make the engine's setTimeout-based timer fire at once.
 */
export const MAX_TIMEOUT_S = 30;

/**
 * A timeout in seconds, if the value is one: a finite number above 0, capped at {@link MAX_TIMEOUT_S}.
 *
 * @param v - The value to test (a tool input field or an option).
 * @returns The seconds, or undefined for anything else.
 */
export function seconds(v: unknown) {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(v, MAX_TIMEOUT_S) : undefined;
}
