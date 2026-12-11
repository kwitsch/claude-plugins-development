import type { CacheTtl } from "../cache/cache.js";
import type { Io } from "../engine/io.js";
import type { Timer } from "../engine/io.js";
import { redraw, ui } from "./ui.js";

/**
 * The prompt cache's countdown and the compaction flags; every event that changes them resets or sets them:
 * `session.start`/`session.end` (`resetCache`), a main-loop response with usage (`cacheWatch`), a ran or queued compaction.
 */
type CacheState = {
  expires: number;
  ttl: CacheTtl;
  lastResponseAt: number | undefined;
  compacted: boolean;
  compactQueued: boolean;
  timer: Timer | undefined;
};

/** The module-level cache state. */
export const cache: CacheState = { expires: 0, ttl: "1h", lastResponseAt: undefined, compacted: false, compactQueued: false, timer: undefined };

/**
 * Resets the countdown and the compaction flags and hides the countdown.
 *
 * @param io - The engine.
 */
export function resetCache(io: Io) {
  cache.expires = 0;
  cache.ttl = "1h";
  cache.lastResponseAt = undefined;
  cache.compacted = false;
  cache.compactQueued = false;

  ui.shownMinutes = null;

  redraw(io);
}
