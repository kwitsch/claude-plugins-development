import type { CacheTtl } from "../cache/cache.js";
import type { Io } from "../engine/io.js";
import type { Timer } from "../engine/io.js";
import { redraw, ui } from "./ui.js";

/**
 * The prompt cache's countdown; every event that changes it resets or sets it:
 * `session.start`/`session.end` (`resetCache`), a main-loop response with usage (`cacheWatch`).
 */
type CacheState = {
  expires: number;
  ttl: CacheTtl;
  lastResponseAt: number | undefined;
  timer: Timer | undefined;
};

/** The module-level cache state. */
export const cache: CacheState = { expires: 0, ttl: "1h", lastResponseAt: undefined, timer: undefined };

/**
 * Resets the countdown and hides the countdown.
 *
 * @param io - The engine.
 */
export function resetCache(io: Io) {
  cache.expires = 0;
  cache.ttl = "1h";
  cache.lastResponseAt = undefined;

  ui.shownMinutes = null;

  redraw(io);
}
