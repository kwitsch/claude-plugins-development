import { CACHE_WINDOW_MS } from "./policy.js";

/** The prompt cache as the countdown knows it; `compacted` is set once the cold-cache compaction ran. */
export type Countdown = { expiresAt: number; compacted: boolean };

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
  const untilCompact = left - CACHE_WINDOW_MS;
  const color = untilCompact >= CACHE_WINDOW_MS ? undefined : blend(Math.min(1, Math.max(0, 1 - untilCompact / CACHE_WINDOW_MS)));

  return { text: minutes < 1 ? "cache <1m" : `cache ${minutes}m`, color } satisfies CountdownView;
}

/**
 * The prompt hint's tail: the context fill, then the 1-hour cache's whole minutes left or `compacted`.
 *
 * @param percent - The context fill in percent, or `undefined` before the engine reported one.
 * @param countdown - The 1-hour cache, or `undefined` (none yet, or a 5-minute cache).
 * @param now - The time now.
 * @returns The text, or `undefined` for no tail.
 */
export function hintTail(percent: number | undefined, countdown: Countdown | undefined, now: number) {
  if (percent === undefined || !Number.isFinite(percent)) {
    return undefined;
  }

  const context = `context ${Math.round(percent)}%`;

  if (countdown === undefined) {
    return context;
  }

  if (countdown.compacted) {
    return `${context} • compacted`;
  }

  const minutes = Math.max(0, Math.floor((countdown.expiresAt - now) / 60_000));

  return `${context} • cache ${minutes}m`;
}
