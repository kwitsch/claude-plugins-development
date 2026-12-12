/** The three fill thresholds in percent; 0 turns a rule off. */
export type Limits = { coldCache: number; weakLimit: number; hardLimit: number };

/** The defaults of the three `userConfig` fields. */
export const DEFAULT_LIMITS = { coldCache: 20, weakLimit: 60, hardLimit: 95 } as const satisfies Limits;

function percentOf(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : fallback;
}

/**
 * Reads the plugin's options; a missing or non-numeric field takes its default, a number is clamped to 0..100.
 *
 * @param options - What `register(on, options)` received.
 * @returns The limits.
 */
export function limitsFrom(options: { readonly cold_cache?: unknown; readonly weak_limit?: unknown; readonly hard_limit?: unknown }) {
  return {
    coldCache: percentOf(options.cold_cache, DEFAULT_LIMITS.coldCache),
    weakLimit: percentOf(options.weak_limit, DEFAULT_LIMITS.weakLimit),
    hardLimit: percentOf(options.hard_limit, DEFAULT_LIMITS.hardLimit),
  } satisfies Limits;
}
