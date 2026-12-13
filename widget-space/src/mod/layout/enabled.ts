import { CATEGORIES, isCategory } from "./places.js";

type Category = (typeof CATEGORIES)[number];

const DEFAULT_ENABLED: ReadonlyArray<Category> = ["toolbar", "infobar"];

/**
 * The key of a place's render checkbox in the menu.
 *
 * @param category - The place.
 * @returns `c:<category>`.
 */
export const enableKey = (category: Category) => `c:${category}`;

/**
 * Reads the stored enabled places: an array of only place names, in CATEGORIES order without duplicates; anything
 * else (missing, not an array, an unknown entry) is the default `toolbar` and `infobar`. `[]` stays `[]`.
 *
 * @param value - What `$.store` holds under `enabled`.
 * @returns The enabled places in tab order.
 */
export function readEnabled(value: unknown) {
  if (!Array.isArray(value)) {
    return [...DEFAULT_ENABLED];
  }

  const list: Array<unknown> = value;

  return list.every((v) => isCategory(v)) ? CATEGORIES.filter((c) => list.includes(c)) : [...DEFAULT_ENABLED];
}

/**
 * Flips one place.
 *
 * @param enabled - The enabled places.
 * @param category - The place to add or remove.
 * @returns The enabled places in CATEGORIES order with `category` added or removed.
 */
export function flipEnabled(enabled: ReadonlyArray<Category>, category: Category) {
  return CATEGORIES.filter((c) => (c === category) !== enabled.includes(c));
}
