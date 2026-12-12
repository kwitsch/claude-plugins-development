import type { Limits } from "./limits.js";

/** How long before a 1-hour cache expires the cold-cache compaction may start. */
export const CACHE_WINDOW_MS = 10 * 60_000;

const reached = (percent: number, limit: number) => limit > 0 && percent >= limit;

/**
 * What a turn end calls for. The hard limit ignores background work, the weak one waits until none runs.
 *
 * @param percent - The context fill.
 * @param background - Whether background work the conversation waits on is running.
 * @param limits - The thresholds.
 * @returns `"hard"`, `"weak"`, or `undefined` for no compaction.
 */
export function turnEndTrigger(percent: number, background: boolean, limits: Limits) {
  if (reached(percent, limits.hardLimit)) {
    return "hard";
  }

  return !background && reached(percent, limits.weakLimit) ? "weak" : undefined;
}

/**
 * When the cold-cache compaction is due. A 1-hour cache has a 10-minute window before it expires; a 5-minute cache is
 * shorter than that window, so it is due once cold.
 *
 * @param expiresAt - When the cache goes cold, in `$.clock.now()`'s milliseconds.
 * @param now - The time now.
 * @param ttl - The cache lifetime.
 * @param percent - The context fill.
 * @param limits - The thresholds.
 * @returns True when the idle chat should be compacted now.
 */
export function coldCacheDue(expiresAt: number, now: number, ttl: "5m" | "1h", percent: number, limits: Limits) {
  return reached(percent, limits.coldCache) && expiresAt - now <= (ttl === "1h" ? CACHE_WINDOW_MS : 0);
}

/**
 * How long to wait before the cold-cache check is worth making.
 *
 * @param expiresAt - When the cache goes cold.
 * @param now - The time now.
 * @param ttl - The cache lifetime.
 * @returns Milliseconds, at least one second.
 */
export function coldCacheDelay(expiresAt: number, now: number, ttl: "5m" | "1h") {
  return Math.max(1000, expiresAt - (ttl === "1h" ? CACHE_WINDOW_MS : 0) - now);
}
