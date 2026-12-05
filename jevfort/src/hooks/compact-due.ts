import type { CacheTtl } from "./cache.ts";

/** How long before the cache expires an auto-compact may start. */
export const CACHE_COMPACT_WINDOW_MS = 10 * 60_000;

/**
 * Whether the cache is close enough to expiry (or already past it) for an auto-compact.
 * Only the 1-hour lifetime has a window: a 5-minute lifetime is shorter than the window, so it compacts once cold.
 *
 * @param expires - When the cache goes cold (`0`: no response seen yet).
 * @param now - The time now.
 * @param ttl - The lifetime in use.
 * @returns `true` when `expires - now` is at most the window.
 */
export function compactDue(expires: number, now: number, ttl: CacheTtl) {
  return expires > 0 && expires - now <= (ttl === "1h" ? CACHE_COMPACT_WINDOW_MS : 0);
}
