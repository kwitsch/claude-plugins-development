import { LIMITS } from "./limits.js";

/**
 * Adds a value as the newest entry of a set and drops the oldest entries past `LIMITS.MAX_TRACKED`.
 *
 * @param set - The bounded set.
 * @param value - The value.
 */
export function capSet<T>(set: Set<T>, value: T) {
  set.delete(value);

  set.add(value);

  for (const old of set) {
    if (set.size <= LIMITS.MAX_TRACKED) {
      break;
    }

    set.delete(old);
  }
}

/**
 * Sets a key as the newest entry of a map and drops the oldest keys past `LIMITS.MAX_TRACKED`.
 *
 * @param map - The bounded map.
 * @param key - The key.
 * @param value - The value.
 */
export function capMap<K, V>(map: Map<K, V>, key: K, value: V) {
  map.delete(key);

  map.set(key, value);

  for (const old of map.keys()) {
    if (map.size <= LIMITS.MAX_TRACKED) {
      break;
    }

    map.delete(old);
  }
}
