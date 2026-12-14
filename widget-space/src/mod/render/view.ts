import { sortByOrder } from "../layout/places.js";
import type { CATEGORIES } from "../layout/places.js";
import { withSpacers } from "../layout/spacer.js";
import type { SPACER_PLACES } from "../layout/spacer.js";
import { refOf } from "../registry/registry.js";
import type { Widget, WidgetPart } from "../registry/registry.js";

type SpacerPlace = (typeof SPACER_PLACES)[number];

type PartStyle = { color?: WidgetPart["color"]; bold?: true; dimColor?: true };

type StyledPart = { text: string; style: PartStyle };

type RowItem = { kind: "statustext"; ref: string; parts: Array<StyledPart> } | { kind: "button"; ref: string; label: string } | { kind: "spacer"; ref: string };

const SGR_COLORS = { black: 30, red: 31, green: 32, yellow: 33, blue: 34, magenta: 35, cyan: 36, white: 37, gray: 90 } as const;

const SGR_BOLD = 1;

const SGR_DIM = 2;

const HINT_JOINER = " · ";

const WIDGET_GAP = " ";

function styleOf(part: WidgetPart) {
  const style: PartStyle = {};

  if (part.color !== undefined) {
    style.color = part.color;
  }

  if (part.bold === true) {
    style.bold = true;
  }

  if (part.dim === true) {
    style.dimColor = true;
  }

  return style;
}

function sgrOf(part: WidgetPart) {
  const codes: Array<number> = [];

  if (part.bold === true) {
    codes.push(SGR_BOLD);
  }

  if (part.dim === true) {
    codes.push(SGR_DIM);
  }

  if (part.color !== undefined) {
    codes.push(SGR_COLORS[part.color]);
  }

  return codes.length === 0 ? part.text : `\u001b[${codes.join(";")}m${part.text}\u001b[0m`;
}

/**
 * What the row draws: the toolbar widgets not hidden, in the user's order; a statustext with zero parts is left
 * out, and a checkbox is a `button` item labelled `✔️ <label>` when checked and `✖️ <label>` when not. The toolbar
 * spacer is a `spacer` item at its slot when it is on; a row whose only item would be the spacer is empty.
 *
 * @param widgets - The registry.
 * @param hidden - The hidden refs.
 * @param order - The refs in the user's order.
 * @param spacers - The places whose spacer is on.
 * @returns The row's items.
 */
export function rowItems(widgets: ReadonlyArray<Widget>, hidden: ReadonlyArray<string>, order: ReadonlyArray<string>, spacers: ReadonlyArray<SpacerPlace>) {
  const items: Array<RowItem> = [];

  for (const w of sortByOrder(withSpacers(widgets), order)) {
    const ref = refOf(w);

    if (w.category !== "toolbar") {
      continue;
    }

    if (w.kind === "spacer") {
      if (spacers.includes("toolbar")) {
        items.push({ kind: "spacer", ref });
      }

      continue;
    }

    if (hidden.includes(ref)) {
      continue;
    }

    if (w.kind === "button") {
      items.push({ kind: "button", ref, label: w.label });
    } else if (w.kind === "checkbox") {
      items.push({ kind: "button", ref, label: `${w.checked ? "✔️" : "✖️"} ${w.label}` });
    } else if (w.kind === "statustext" && w.parts.length > 0) {
      items.push({ kind: "statustext", ref, parts: w.parts.map((p) => ({ text: p.text, style: styleOf(p) })) });
    }
  }

  return items.some((i) => i.kind !== "spacer") ? items : [];
}

/**
 * What the menu lists for one place: its widgets and, in the toolbar and the statusbar, its spacer, in the user's
 * order, with a label saying whether each is shown (a spacer: whether it is on).
 *
 * @param widgets - The registry.
 * @param hidden - The hidden refs.
 * @param order - The refs in the user's order.
 * @param category - The place of the active tab.
 * @param spacers - The places whose spacer is on.
 * @returns One `{ ref, label, isFirst, isLast }` per entry, `✔️ <title> (<plugin>)` when shown or on, `✖️ <title> (<plugin>)`
 *   when hidden or off (the spacer's title is `Spacer`, its plugin `widget-space`).
 */
export function menuItems(widgets: ReadonlyArray<Widget>, hidden: ReadonlyArray<string>, order: ReadonlyArray<string>, category: (typeof CATEGORIES)[number], spacers: ReadonlyArray<SpacerPlace>) {
  const list = sortByOrder(withSpacers(widgets), order).filter((w) => w.category === category);

  return list.map((w, i) => {
    const ref = refOf(w);

    const isOn = w.kind === "spacer" ? spacers.includes(w.category) : !hidden.includes(ref);

    return { ref, label: `${isOn ? "✔️" : "✖️"} ${w.title} (${w.plugin})`, isFirst: i === 0, isLast: i === list.length - 1 };
  });
}

/**
 * What the status line adds: the statusbar statustexts not hidden and with at least one part, in the user's order,
 * each part SGR-encoded, the widgets apart by a dim ` · ` (the infobar tail's joiner) or, when the separator is off, by
 * one plain space.
 *
 * @param widgets - The registry.
 * @param hidden - The hidden refs.
 * @param order - The refs in the user's order.
 * @param isSeparated - Whether the widgets are apart by the dim ` · ` (true) or one plain space (false).
 * @returns The line, or undefined when there is nothing to show.
 */
export function statusText(widgets: ReadonlyArray<Widget>, hidden: ReadonlyArray<string>, order: ReadonlyArray<string>, isSeparated: boolean) {
  const texts = sortByOrder(widgets, order)
    .filter((w): w is Extract<Widget, { kind: "statustext" }> => w.category === "statusbar" && w.kind === "statustext" && w.parts.length > 0 && !hidden.includes(refOf(w)))
    .map((w) => w.parts.map((p) => sgrOf(p)).join(""));

  const gap = isSeparated ? `\u001b[${SGR_DIM}m${HINT_JOINER}\u001b[0m` : WIDGET_GAP;

  return texts.length > 0 ? texts.join(gap) : undefined;
}

/**
 * The status line split at the statusbar spacer: the styled parts of the shown statustexts before and after it, a
 * dim `{ text: " · ", style: { dimColor: true } }` entry (the infobar tail's joiner) between two widgets on the same
 * side, or a plain `{ text: WIDGET_GAP, style: {} }` entry when the separator is off (none next to the spacer).
 *
 * @param widgets - The registry.
 * @param hidden - The hidden refs.
 * @param order - The refs in the user's order.
 * @param spacers - The places whose spacer is on.
 * @param isSeparated - Whether the entry between two widgets is the dim ` · ` (true) or one plain space (false).
 * @returns `{ left, right }` (`left` may be empty), or undefined when the statusbar spacer is off or no shown
 *   statustext with parts sits after it.
 */
export function statusSplit(widgets: ReadonlyArray<Widget>, hidden: ReadonlyArray<string>, order: ReadonlyArray<string>, spacers: ReadonlyArray<SpacerPlace>, isSeparated: boolean) {
  if (!spacers.includes("statusbar")) {
    return undefined;
  }

  const left: Array<StyledPart> = [];
  const right: Array<StyledPart> = [];
  const gap: StyledPart = isSeparated ? { text: HINT_JOINER, style: { dimColor: true } } : { text: WIDGET_GAP, style: {} };
  let side = left;

  for (const w of sortByOrder(withSpacers(widgets), order)) {
    if (w.category !== "statusbar") {
      continue;
    }

    if (w.kind === "spacer") {
      side = right;

      continue;
    }

    if (w.parts.length === 0 || hidden.includes(refOf(w))) {
      continue;
    }

    if (side.length > 0) {
      side.push({ ...gap, style: { ...gap.style } });
    }

    side.push(...w.parts.map((p) => ({ text: p.text, style: styleOf(p) })));
  }

  return right.length > 0 ? { left, right } : undefined;
}

/**
 * What the prompt hint's tail adds: the infobar infotexts not hidden and not empty, in the user's order, joined
 * with ` · `.
 *
 * @param widgets - The registry.
 * @param hidden - The hidden refs.
 * @param order - The refs in the user's order.
 * @returns The text, or undefined when there is nothing to show.
 */
export function hintText(widgets: ReadonlyArray<Widget>, hidden: ReadonlyArray<string>, order: ReadonlyArray<string>) {
  const texts = sortByOrder(widgets, order)
    .filter((w): w is Extract<Widget, { kind: "infotext" }> => w.category === "infobar" && w.kind === "infotext" && w.text !== "" && !hidden.includes(refOf(w)))
    .map((w) => w.text);

  return texts.length > 0 ? texts.join(HINT_JOINER) : undefined;
}
