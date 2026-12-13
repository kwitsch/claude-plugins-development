import { MAX_ORDER } from "../registry/counts.js";
import { refOf } from "../registry/registry.js";

/** The places a widget can be drawn in, in the order of the `/widgets` tabs. */
export const CATEGORIES = ["toolbar", "statusbar", "infobar"] as const;

/**
 * Whether a value names a place.
 *
 * @param v - The value.
 * @returns True for `toolbar`, `statusbar` and `infobar`.
 */
export const isCategory = (v: unknown): v is (typeof CATEGORIES)[number] => CATEGORIES.some((c) => c === v);

/**
 * Reads the stored order: an array of strings, cut to the first `MAX_ORDER` (the front holds the present widgets);
 * anything else is no order.
 *
 * @param value - What `$.store` holds under `order`.
 * @returns The refs in the user's order.
 */
export function readOrder(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  const list: Array<unknown> = value;
  const refs = list.filter((v): v is string => typeof v === "string");

  return refs.length === list.length ? refs.slice(0, MAX_ORDER) : [];
}

/**
 * Sorts the registry by the user's order: first the entries whose ref is in `order`, by their index there, then the
 * rest in registry order.
 *
 * @param widgets - The registry (optionally with the spacers appended).
 * @param order - The refs in the user's order.
 * @returns A new sorted list.
 */
export function sortByOrder<T extends { plugin: string; id: string }>(widgets: ReadonlyArray<T>, order: ReadonlyArray<string>) {
  const ranked = widgets.map((w, i) => {
    const at = order.indexOf(refOf(w));

    return { w, i, rank: at === -1 ? order.length : at };
  });

  ranked.sort((a, b) => a.rank - b.rank || a.i - b.i);

  return ranked.map((r) => r.w);
}

/**
 * Moves an entry one step within its place: it swaps with the nearest entry of the same category in the sorted
 * registry.
 *
 * @param widgets - The registry (optionally with the spacers appended).
 * @param order - The stored order.
 * @param ref - The ref to move.
 * @param by - -1 moves up, 1 moves down.
 * @returns The new order (present refs first, then the refs of absent widgets, cut to `MAX_ORDER`), or undefined
 *   when the ref is absent or already first or last of its place.
 */
export function moveRef<T extends { plugin: string; id: string; category: string }>(widgets: ReadonlyArray<T>, order: ReadonlyArray<string>, ref: string, by: -1 | 1) {
  const full = sortByOrder(widgets, order);
  const at = full.findIndex((w) => refOf(w) === ref);

  if (at === -1) {
    return undefined;
  }

  const self = full[at];
  let to = at + by;

  while (to >= 0 && to < full.length && full[to].category !== self.category) {
    to += by;
  }

  if (to < 0 || to >= full.length) {
    return undefined;
  }

  full[at] = full[to];
  full[to] = self;

  const present = new Set(widgets.map((w) => refOf(w)));

  return [...full.map((w) => refOf(w)), ...order.filter((r) => !present.has(r))].slice(0, MAX_ORDER);
}
