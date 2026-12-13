import type { Widget } from "../registry/registry.js";

/** The places that have a built-in spacer, in the order of the `/widgets` tabs. */
export const SPACER_PLACES = ["toolbar", "statusbar"] as const;

type SpacerPlace = (typeof SPACER_PLACES)[number];

/** A built-in spacer: a widget-space entry that right-aligns the shown widgets after it in its place. */
export type Spacer = { plugin: "widget-space"; id: "toolbar-spacer" | "statusbar-spacer"; title: "Spacer"; category: SpacerPlace; kind: "spacer" };

const SPACERS: ReadonlyArray<Spacer> = [
  { plugin: "widget-space", id: "toolbar-spacer", title: "Spacer", category: "toolbar", kind: "spacer" },
  { plugin: "widget-space", id: "statusbar-spacer", title: "Spacer", category: "statusbar", kind: "spacer" },
];

const isSpacerPlace = (v: unknown): v is SpacerPlace => SPACER_PLACES.some((p) => p === v);

/**
 * The registry with the two built-in spacers appended in memory. They are never stored, so plugins cannot register,
 * replace or count them.
 *
 * @param widgets - The registry.
 * @returns A new list: the registry, then the toolbar and the statusbar spacer.
 */
export function withSpacers(widgets: ReadonlyArray<Widget>) {
  return [...widgets, ...SPACERS];
}

/**
 * Reads the stored spacer places: an array of only place names, in SPACER_PLACES order without duplicates; anything
 * else (missing, not an array, an unknown entry) is no spacer. `[]` stays `[]`.
 *
 * @param value - What `$.store` holds under `spacers`.
 * @returns The places with a spacer on, in tab order.
 */
export function readSpacers(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  const list: Array<unknown> = value;

  return list.every((v) => isSpacerPlace(v)) ? SPACER_PLACES.filter((p) => list.includes(p)) : [];
}

/**
 * Switches one place's spacer: on when it is off, off when it is on.
 *
 * @param on - The places with a spacer on.
 * @param place - The place to switch.
 * @returns The new places with a spacer on, in tab order.
 */
export function flipSpacer(on: ReadonlyArray<SpacerPlace>, place: SpacerPlace) {
  const had = on.includes(place);

  return SPACER_PLACES.filter((p) => (p === place ? !had : on.includes(p)));
}

/**
 * The place of a built-in spacer ref.
 *
 * @param ref - A widget ref.
 * @returns `toolbar` or `statusbar` for the two built-in spacer refs, undefined for any other ref.
 */
export function spacerPlace(ref: string) {
  return SPACER_PLACES.find((p) => ref === `widget-space/${p}-spacer`);
}
