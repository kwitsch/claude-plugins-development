/** The prompt cache as the countdown knows it; `compacted` is set once the cold-cache compaction ran. */
export type Countdown = { expiresAt: number; compacted: boolean };

/**
 * The prompt hint's tail: the context fill, then the 1-hour cache's whole minutes left or `compacted`.
 *
 * @param percent - The context fill in percent, or `undefined` before the engine reported one or after a compaction; a missing or 0 fill leaves the context part out.
 * @param countdown - The 1-hour cache, or `undefined` (none yet, or a 5-minute cache); without it the cache part is left out.
 * @param now - The time now.
 * @returns The text, or `undefined` for no tail.
 */
export function hintTail(percent: number | undefined, countdown: Countdown | undefined, now: number) {
  const parts: Array<string> = [];

  if (percent !== undefined && Number.isFinite(percent) && Math.round(percent) > 0) {
    parts.push(`context ${Math.round(percent)}%`);
  }

  if (countdown !== undefined) {
    parts.push(countdown.compacted ? "compacted" : `cache ${Math.max(0, Math.floor((countdown.expiresAt - now) / 60_000))}m`);
  }

  return parts.length === 0 ? undefined : parts.join(" • ");
}
