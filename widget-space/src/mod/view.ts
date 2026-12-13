import { sortByOrder } from "./layout/places.ts";
import type { CATEGORIES } from "./layout/places.ts";
import { refOf } from "./registry.ts";
import type { Widget, WidgetPart } from "./registry.ts";

type PartStyle = { color?: WidgetPart["color"]; bold?: true; dimColor?: true };

type RowItem = { kind: "statustext"; ref: string; parts: Array<{ text: string; style: PartStyle }> } | { kind: "button"; ref: string; label: string };

const SGR_COLORS = { black: 30, red: 31, green: 32, yellow: 33, blue: 34, magenta: 35, cyan: 36, white: 37, gray: 90 } as const;

const SGR_BOLD = 1;

const SGR_DIM = 2;

const WIDGET_GAP = " ";

const HINT_JOINER = " · ";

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
 * What the row draws: the AbovePrompt widgets not hidden, in the user's order; a statustext with zero parts is left
 * out.
 *
 * @param widgets - The registry.
 * @param hidden - The hidden refs.
 * @param order - The refs in the user's order.
 * @returns The row's items.
 */
export function rowItems(widgets: ReadonlyArray<Widget>, hidden: ReadonlyArray<string>, order: ReadonlyArray<string>) {
  const items: Array<RowItem> = [];

  for (const w of sortByOrder(widgets, order)) {
    const ref = refOf(w);

    if (w.category !== "AbovePrompt" || hidden.includes(ref)) {
      continue;
    }

    if (w.kind === "button") {
      items.push({ kind: "button", ref, label: w.label });
    } else if (w.kind === "statustext" && w.parts.length > 0) {
      items.push({ kind: "statustext", ref, parts: w.parts.map((p) => ({ text: p.text, style: styleOf(p) })) });
    }
  }

  return items;
}

/**
 * What the menu lists for one place: its widgets in the user's order, with a label saying whether each is shown.
 *
 * @param widgets - The registry.
 * @param hidden - The hidden refs.
 * @param order - The refs in the user's order.
 * @param category - The place of the active tab.
 * @returns One `{ ref, label, isFirst, isLast }` per widget, `✔️ <title> (<plugin>)` when shown, `✖️ <title> (<plugin>)`
 *   when hidden.
 */
export function menuItems(widgets: ReadonlyArray<Widget>, hidden: ReadonlyArray<string>, order: ReadonlyArray<string>, category: (typeof CATEGORIES)[number]) {
  const list = sortByOrder(widgets, order).filter((w) => w.category === category);

  return list.map((w, i) => {
    const ref = refOf(w);

    return { ref, label: `${hidden.includes(ref) ? "✖️" : "✔️"} ${w.title} (${w.plugin})`, isFirst: i === 0, isLast: i === list.length - 1 };
  });
}

/**
 * What the status line adds: the Statusbar statustexts not hidden and with at least one part, in the user's order,
 * each part SGR-encoded, the widgets one space apart.
 *
 * @param widgets - The registry.
 * @param hidden - The hidden refs.
 * @param order - The refs in the user's order.
 * @returns The line, or undefined when there is nothing to show.
 */
export function statusText(widgets: ReadonlyArray<Widget>, hidden: ReadonlyArray<string>, order: ReadonlyArray<string>) {
  const texts: Array<string> = [];

  for (const w of sortByOrder(widgets, order)) {
    if (w.category === "Statusbar" && w.kind === "statustext" && w.parts.length > 0 && !hidden.includes(refOf(w))) {
      texts.push(w.parts.map((p) => sgrOf(p)).join(""));
    }
  }

  return texts.length === 0 ? undefined : texts.join(WIDGET_GAP);
}

/**
 * What the prompt hint's tail adds: the PromptHint infotexts not hidden and not empty, in the user's order, joined
 * with ` · `.
 *
 * @param widgets - The registry.
 * @param hidden - The hidden refs.
 * @param order - The refs in the user's order.
 * @returns The text, or undefined when there is nothing to show.
 */
export function hintText(widgets: ReadonlyArray<Widget>, hidden: ReadonlyArray<string>, order: ReadonlyArray<string>) {
  const texts: Array<string> = [];

  for (const w of sortByOrder(widgets, order)) {
    if (w.category === "PromptHint" && w.kind === "infotext" && w.text !== "" && !hidden.includes(refOf(w))) {
      texts.push(w.text);
    }
  }

  return texts.length === 0 ? undefined : texts.join(HINT_JOINER);
}
