import { refOf } from "./registry.ts";
import type { Widget, WidgetPart } from "./registry.ts";

type PartStyle = { color?: WidgetPart["color"]; bold?: true; dimColor?: true };

type RowItem = { kind: "statustext"; ref: string; parts: Array<{ text: string; style: PartStyle }> } | { kind: "button"; ref: string; label: string };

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

/**
 * What the row draws: the widgets not hidden, in registration order; a statustext with zero parts is left out.
 *
 * @param widgets - The registry.
 * @param hidden - The hidden refs.
 * @returns The row's items.
 */
export function rowItems(widgets: ReadonlyArray<Widget>, hidden: ReadonlyArray<string>) {
  const items: Array<RowItem> = [];

  for (const w of widgets) {
    const ref = refOf(w);

    if (hidden.includes(ref)) {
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
 * What the menu lists: every registered widget with a label saying whether it is shown.
 *
 * @param widgets - The registry.
 * @param hidden - The hidden refs.
 * @returns One `{ ref, label }` per widget, `✔️ <title> (<plugin>)` when shown, `✖️ <title> (<plugin>)` when hidden.
 */
export function menuItems(widgets: ReadonlyArray<Widget>, hidden: ReadonlyArray<string>) {
  return widgets.map((w) => {
    const ref = refOf(w);

    return { ref, label: `${hidden.includes(ref) ? "✖️" : "✔️"} ${w.title} (${w.plugin})` };
  });
}
