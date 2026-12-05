import { availableParallelism } from "node:os";

/** Cap on the additionalContext findings text of one message (one report, or the reports one delivery carries). */
export const MAX_CONTEXT_CHARS = 4000;

export const MAX_BUFFER_BYTES = 10 * 1024 * 1024;

/** Above this many lintable files the watch list is empty (nothing watched), as dprint's watch-list.mts. */
export const WATCH_LIMIT = 5000;

/** Entry cap of every capped state map (`written`, `roots`, `scratchpads`, `keys`, `outbox`, `active`); `capSet` drops the oldest. */
export const STATE_CAP = 5000;

/**
 * Sets `key` as the newest entry of a capped map: a re-set key moves to the end, and past `STATE_CAP` the oldest
 * entries are dropped.
 *
 * @param map - The capped map.
 * @param key - Key to set.
 * @param value - Value to store.
 */
export function capSet<K, V>(map: Map<K, V>, key: K, value: V) {
  map.delete(key);

  map.set(key, value);

  while (map.size > STATE_CAP) {
    const oldest = map.keys().next();

    if (oldest.done) {
      break;
    }

    map.delete(oldest.value);
  }
}

/**
 * Concurrent FileChanged lints per server process (3 on 12 cores, at least 2), held in memory by `acquireSlot` with
 * FIFO waiters; other sessions' server processes have their own (R2). Exported for the tests.
 */
export const FILE_CHANGED_SLOTS = Math.max(2, Math.floor(availableParallelism() / 4));
