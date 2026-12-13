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
 * The prompt hint's tail: the context fill, then the 1-hour cache's whole minutes left, `cache cold` once it lapsed, or `compacted`.
 *
 * @param percent - The context fill in percent, or `undefined` before the engine reported one or after a compaction; an unknown fill reads 0%.
 * @param countdown - The 1-hour cache, or `undefined` (none yet, or a 5-minute cache); without it the cache part is left out.
 * @param now - The time now.
 * @returns The text; the context part is always there.
 */
export function hintTail(percent: number | undefined, countdown: Countdown | undefined, now: number) {
  const parts = [`context ${percent !== undefined && Number.isFinite(percent) ? Math.round(percent) : 0}%`];

  if (countdown !== undefined) {
    parts.push(cachePart(countdown, now));
  }

  return parts.join(" · ");
}
