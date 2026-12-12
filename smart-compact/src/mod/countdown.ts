/** The prompt cache as the countdown knows it; `compacted` is set once the cold-cache compaction ran. */
export type Countdown = { expiresAt: number; compacted: boolean };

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
