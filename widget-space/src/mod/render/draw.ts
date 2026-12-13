import type { WidgetPart } from "../registry/registry.js";

type Part = { text: string; style: { color?: WidgetPart["color"]; bold?: true; dimColor?: true } };

type Item = { kind: "statustext"; ref: string; parts: ReadonlyArray<Part> } | { kind: "button"; ref: string; label: string } | { kind: "spacer"; ref: string };

/** The node makers a tree is drawn with: closures over the host's `Box`, `Text` and `Button` factories, built in `register.ts`. */
export type Makers<N> = { text: (part: Part) => N; button: (ref: string, label: string) => N; filler: () => N; row: (children: Array<N>) => N; column: (children: Array<N>) => N };

const GAP: Part = { text: " ", style: {} };

/**
 * The toolbar row: a text per part, a button per button and a filler (`Box({ flexGrow: 1 })`) per spacer, a one-space
 * text between items.
 *
 * @param items - The row's items (`rowItems`).
 * @param make - The node makers.
 * @returns The row node.
 */
export function rowTree<N>(items: ReadonlyArray<Item>, make: Pick<Makers<N>, "text" | "button" | "filler" | "row">) {
  const children: Array<N> = [];

  for (const item of items) {
    if (children.length > 0) {
      children.push(make.text(GAP));
    }

    if (item.kind === "button") {
      children.push(make.button(item.ref, item.label));
    } else if (item.kind === "spacer") {
      children.push(make.filler());
    } else {
      for (const part of item.parts) {
        children.push(make.text(part));
      }
    }
  }

  return make.row(children);
}

/**
 * The status line with a spacer: a row of the left parts, a filler and the right parts, under the status line node.
 *
 * @param top - The node `next(e)` returned (the user's status line), or null or undefined.
 * @param split - The parts before and after the spacer (`statusSplit`).
 * @param make - The node makers.
 * @returns `column([top, row])`, or the row alone when `top` is null or undefined.
 */
export function statusTree<N>(top: N | null | undefined, split: { left: ReadonlyArray<Part>; right: ReadonlyArray<Part> }, make: Pick<Makers<N>, "text" | "filler" | "row" | "column">) {
  const row = make.row([...split.left.map((p) => make.text(p)), make.filler(), ...split.right.map((p) => make.text(p))]);

  return top === null || top === undefined ? row : make.column([top, row]);
}
