/** How long one request may take, in seconds, when the call gives no valid `timeout` of its own. */
export const DEFAULT_TIMEOUT_S = 20;

/**
 * The longest timeout in seconds; a longer one counts as this. Kept at 30 s so the latency model and the contract with
 * the plugins that call `request` stay as they were.
 */
export const MAX_TIMEOUT_S = 30;

/**
 * A timeout in seconds, if the value is one: a finite number above 0, capped at {@link MAX_TIMEOUT_S}.
 *
 * @param v - The value to test (the call's `timeout` input).
 * @returns The seconds, or undefined for anything else.
 */
export function seconds(v: unknown) {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(v, MAX_TIMEOUT_S) : undefined;
}
