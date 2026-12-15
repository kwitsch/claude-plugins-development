import { BORDER_KEY } from "./border.js";
import type { CATEGORIES } from "./places.js";
import { isCategory } from "./places.js";

/**
 * The key of a widget's button in the row.
 *
 * @param ref - The widget's ref.
 * @returns `w:<ref>`.
 */
export const rowKey = (ref: string) => `w:${ref}`;

/**
 * The key of a widget's toggle in the menu.
 *
 * @param ref - The widget's ref.
 * @returns `m:<ref>`.
 */
export const menuKey = (ref: string) => `m:${ref}`;

/**
 * The key of a widget's arrow in the menu.
 *
 * @param ref - The widget's ref.
 * @param by - -1 for the up arrow, 1 for the down arrow.
 * @returns `u:<ref>` for -1, `d:<ref>` for 1.
 */
export const moveKey = (ref: string, by: -1 | 1) => `${by === -1 ? "u" : "d"}:${ref}`;

/**
 * The key of a place's tab in the menu.
 *
 * @param category - The place.
 * @returns `t:<category>`.
 */
export const tabKey = (category: (typeof CATEGORIES)[number]) => `t:${category}`;

/** The key of the statusbar separator's checkbox in the pane. */
export const SEPARATOR_KEY = "s:separator";

/**
 * Reads a pressed element's key.
 *
 * @param element - `e.element` of `ui.press`.
 * @returns `{ kind: "tab", category }`, `{ kind: "enable", category }`, `{ kind: "separator" }`,
 *   `{ kind: "border" }`, `{ kind: "row" | "menu", ref }`, `{ kind: "move", ref, by }`, or undefined for a key that is not widget-space's.
 */
export function readKey(element: string) {
  if (element === SEPARATOR_KEY) {
    return { kind: "separator" as const };
  }

  if (element === BORDER_KEY) {
    return { kind: "border" as const };
  }

  const rest = element.slice(2);

  if (element.startsWith("t:")) {
    return isCategory(rest) ? { kind: "tab" as const, category: rest } : undefined;
  }

  if (element.startsWith("c:")) {
    return isCategory(rest) ? { kind: "enable" as const, category: rest } : undefined;
  }

  if (!rest.includes("/")) {
    return undefined;
  }

  if (element.startsWith("w:")) {
    return { kind: "row" as const, ref: rest };
  }

  if (element.startsWith("m:")) {
    return { kind: "menu" as const, ref: rest };
  }

  if (element.startsWith("u:")) {
    return { kind: "move" as const, ref: rest, by: -1 as const };
  }

  if (element.startsWith("d:")) {
    return { kind: "move" as const, ref: rest, by: 1 as const };
  }

  return undefined;
}
