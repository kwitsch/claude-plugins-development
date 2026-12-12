import { LIMITS } from "./limits.js";

function cap<K>(c: { delete: (k: K) => boolean; keys: () => Iterable<K>; size: number }, key: K, add: () => void) {
  c.delete(key);

  add();

  for (const old of c.keys()) {
    if (c.size <= LIMITS.MAX_TRACKED) {
      break;
    }

    c.delete(old);
  }
}

/**
 * Adds a value as the newest entry of a set and drops the oldest entries past `LIMITS.MAX_TRACKED`.
 *
 * @param set - The bounded set.
 * @param value - The value.
 */
export function capSet<T>(set: Set<T>, value: T) {
  cap(set, value, () => set.add(value));
}

/**
 * Sets a key as the newest entry of a map and drops the oldest keys past `LIMITS.MAX_TRACKED`.
 *
 * @param map - The bounded map.
 * @param key - The key.
 * @param value - The value.
 */
export function capMap<K, V>(map: Map<K, V>, key: K, value: V) {
  cap(map, key, () => map.set(key, value));
}
