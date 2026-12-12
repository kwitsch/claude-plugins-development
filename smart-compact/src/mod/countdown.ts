import { CACHE_WINDOW_MS } from "./policy.js";

/** The prompt cache as the countdown knows it; `compacted` is set once the cold-cache compaction ran. */
export type Countdown = { expiresAt: number; ttl: "5m" | "1h"; compacted: boolean };

/** What the band draws: the words and their colour (`undefined`: the normal text colour). */
export type CountdownView = { text: string; color: string | undefined };

/** The words shown after the cold-cache compaction, in place of the time. */
export const COMPACTED_TEXT = "cache compacted";

const YELLOW = [255, 214, 10] as const;
const RED = [255, 59, 48] as const;

function blend(ratio: number) {
  const channel = (i: 0 | 1 | 2) => Math.round(YELLOW[i] + (RED[i] - YELLOW[i]) * ratio);

  return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
}

/**
 * The band's countdown: the cache's time left in the normal colour until 10 minutes before the cold-cache compaction,
 * then yellow turning red as it nears; `cache cold` in red once the cache lapsed, `cache compacted` after the compaction.
 *
 * @param countdown - The cache, or `undefined` before the first response.
 * @param now - The time now.
 * @returns What to draw, or `undefined` for nothing.
 */
export function countdownView(countdown: Countdown | undefined, now: number) {
  if (countdown === undefined) {
    return undefined;
  }

  if (countdown.compacted) {
    return { text: COMPACTED_TEXT, color: undefined } satisfies CountdownView;
  }

  const left = countdown.expiresAt - now;

  if (left <= 0) {
    return { text: "cache cold", color: blend(1) } satisfies CountdownView;
  }

  const minutes = Math.floor(left / 60_000);
  const untilCompact = left - (countdown.ttl === "1h" ? CACHE_WINDOW_MS : 0);
  const color = untilCompact >= CACHE_WINDOW_MS ? undefined : blend(Math.min(1, Math.max(0, 1 - untilCompact / CACHE_WINDOW_MS)));

  return { text: minutes < 1 ? "cache <1m" : `cache ${minutes}m`, color } satisfies CountdownView;
}
