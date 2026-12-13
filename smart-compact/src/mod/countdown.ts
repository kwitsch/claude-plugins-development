/** The prompt cache as the countdown knows it; `compacted` is set once the cold-cache compaction ran. */
export type Countdown = { expiresAt: number; compacted: boolean };

function cachePart(countdown: Countdown, now: number) {
  if (countdown.compacted) {
    return "compacted";
  }

  const left = countdown.expiresAt - now;

  if (left <= 0) {
    return "cache cold";
  }

  return `cache ${Math.floor(left / 60_000)}m`;
}

/**
 * The text of the infobar's cache widget: the 1-hour cache's whole minutes left, `cache cold` once it lapsed, or `compacted`.
 *
 * @param countdown - The 1-hour cache, or `undefined` (none yet, or a 5-minute cache).
 * @param now - The time now.
 * @returns The text; empty without a 1-hour cache, which draws nothing.
 */
export function cacheText(countdown: Countdown | undefined, now: number) {
  return countdown === undefined ? "" : cachePart(countdown, now);
}
