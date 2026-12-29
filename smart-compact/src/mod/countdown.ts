/** The prompt cache as the countdown knows it; `compacted` is set once the cold-cache compaction ran. */
export type Countdown = { expiresAt: number; compacted: boolean };

const HOT_MS = 55 * 60_000;

function cachePart(countdown: Countdown, now: number) {
  if (countdown.compacted) {
    return "compacted";
  }

  const left = countdown.expiresAt - now;

  if (left <= 0) {
    return "♻️ cold";
  }

  if (left > HOT_MS) {
    return "♻️ hot";
  }

  return `♻️ ${Math.floor(left / 60_000)}m`;
}

/**
 * The text of the infobar's cache widget: `♻️ empty` without a 1-hour cache, `♻️ hot` while more than 55 minutes are
 * left, then the whole minutes left, `♻️ cold` once the cache lapsed, or `compacted`.
 *
 * @param countdown - The 1-hour cache, or `undefined` (none yet, or a 5-minute cache).
 * @param now - The time now.
 * @returns The text, never empty.
 */
export function cacheText(countdown: Countdown | undefined, now: number) {
  return countdown === undefined ? "♻️ empty" : cachePart(countdown, now);
}
