import type { CATEGORIES } from "../layout/places.js";
import type { COLORS } from "../spec.js";
import { MAX_HIDDEN, MAX_PER_PLUGIN, MAX_WIDGETS } from "./counts.js";
import type { JsonObject } from "./json.js";

type Category = (typeof CATEGORIES)[number];

/** One string of a statustext (structurally the contract's `WidgetSpacePart`). */
export type WidgetPart = { text: string; color?: (typeof COLORS)[number]; bold?: boolean; dim?: boolean };

/** A registered widget (structurally the contract's `WidgetSpaceWidget`). */
export type Widget =
  | { plugin: string; id: string; title: string; category: Extract<Category, "toolbar" | "statusbar">; kind: "statustext"; parts: Array<WidgetPart> }
  | { plugin: string; id: string; title: string; category: Extract<Category, "toolbar">; kind: "button"; label: string; press: { tool: string; input?: JsonObject } }
  | { plugin: string; id: string; title: string; category: Extract<Category, "infobar">; kind: "infotext"; text: string }
  | { plugin: string; id: string; title: string; category: Extract<Category, "toolbar">; kind: "checkbox"; label: string; checked: boolean; onChanged: { tool: string; input?: JsonObject } };

/**
 * A widget's ref: its address in the registry, the hidden list and the element keys.
 *
 * @param w - The widget.
 * @returns `<plugin>/<id>`.
 */
export const refOf = (w: { plugin: string; id: string }) => `${w.plugin}/${w.id}`;

/**
 * Registers or updates a widget: one with the same ref is replaced in place, a new one is appended unless its plugin
 * has `MAX_PER_PLUGIN` widgets or the registry `MAX_WIDGETS`.
 *
 * @param list - The registry.
 * @param widget - The widget to set.
 * @returns `{ list }`, the new registry, or `{ error }`.
 */
export function upsert(list: ReadonlyArray<Widget>, widget: Widget) {
  const ref = refOf(widget);
  const at = list.findIndex((w) => refOf(w) === ref);

  if (at !== -1) {
    return { list: list.map((w, i) => (i === at ? widget : w)) };
  }

  if (list.filter((w) => w.plugin === widget.plugin).length >= MAX_PER_PLUGIN || list.length >= MAX_WIDGETS) {
    return { error: "too many widgets" };
  }

  return { list: [...list, widget] };
}

/**
 * Hides a shown ref or shows a hidden one, keeping the newest `MAX_HIDDEN` refs.
 *
 * @param hidden - The hidden refs.
 * @param ref - The ref to toggle.
 * @returns The new hidden refs.
 */
export function toggleHidden(hidden: ReadonlyArray<string>, ref: string) {
  const next = hidden.includes(ref) ? hidden.filter((r) => r !== ref) : [...hidden, ref];

  return next.slice(-MAX_HIDDEN);
}

/**
 * Reads the stored hidden refs: an array of strings, cut to the newest `MAX_HIDDEN`; anything else is nothing hidden.
 *
 * @param value - What `$.store` holds under `hidden`.
 * @returns The hidden refs.
 */
export function readHidden(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  const list: Array<unknown> = value;
  const refs = list.filter((v): v is string => typeof v === "string");

  return refs.length === list.length ? refs.slice(-MAX_HIDDEN) : [];
}
