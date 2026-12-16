import { SETTINGS_TITLE, WIDGETS_TITLE } from "../layout/areas.js";
import { BORDER_KEY, BORDER_LABEL } from "../layout/border.js";
import { enableKey } from "../layout/enabled.js";
import { menuKey, moveKey, SEPARATOR_KEY, tabKey } from "../layout/keys.js";
import { CATEGORIES } from "../layout/places.js";
import { SEPARATOR_LABEL } from "../layout/separator.js";
import { ENABLE_LABEL, NO_WIDGETS } from "../layout/texts.js";

type Category = (typeof CATEGORIES)[number];

type Entry = { ref: string; label: string; isFirst: boolean; isLast: boolean };

type ButtonProps = { key: string; label: string; variant?: "primary"; dimColor?: true };

/** The node makers the pane is drawn with: closures over the host's `Box`, `Text` and `Button` factories, built in `register.ts`; `area` is a bordered column whose first line is the bold title when it has one; `cell` is a fixed-width, non-shrinking box around one node. */
export type PaneMakers<N> = { button: (props: ButtonProps) => N; note: (text: string) => N; row: (children: Array<N>) => N; column: (children: Array<N>) => N; area: (title: string | undefined, children: Array<N>) => N; cell: (width: number, child: N) => N };

/**
 * The `/widgets` pane: the three areas, the tab row (untitled), Settings (the active place's checkbox, the Border checkbox in the Toolbar tab and the Separator checkbox in the Statusbar tab) and Widgets (a table with one row per entry: a fixed-width toggle cell, then up and down, or the empty note).
 *
 * @param view - The active tab, its entries, the enabled places, whether the statusbar separator is on and whether the toolbar border is on.
 * @param make - The node makers.
 * @returns The pane node.
 */
export function paneTree<N>(view: { tab: Category; items: ReadonlyArray<Entry>; enabled: ReadonlyArray<Category>; separator: boolean; border: boolean }, make: PaneMakers<N>) {
  const { tab, items, enabled, separator, border } = view;

  const label = (c: Category) => `${c[0].toUpperCase()}${c.slice(1)}`;

  const tabs = make.row(CATEGORIES.map((c) => make.button(c === tab ? { key: tabKey(c), label: label(c), variant: "primary" } : { key: tabKey(c), label: label(c), dimColor: true })));

  const check = make.button({ key: enableKey(tab), label: `${enabled.includes(tab) ? "✔️" : "✖️"} ${ENABLE_LABEL} ${label(tab)}` });

  const framed = make.button({ key: BORDER_KEY, label: `${border ? "✔️" : "✖️"} ${BORDER_LABEL}` });

  const separate = make.button({ key: SEPARATOR_KEY, label: `${separator ? "✔️" : "✖️"} ${SEPARATOR_LABEL}` });

  const settings = tab === "toolbar" ? [check, framed] : tab === "statusbar" ? [check, separate] : [check];

  const arrow = (entry: Entry, by: -1 | 1) => {
    const key = moveKey(entry.ref, by);

    const label = by === -1 ? "↑" : "↓";

    return (by === -1 ? entry.isFirst : entry.isLast) ? make.button({ key, label, dimColor: true }) : make.button({ key, label });
  };

  const toggle = (entry: Entry) => make.button({ key: menuKey(entry.ref), label: entry.label });

  const width = Math.max(0, ...items.map((e) => Array.from(e.label).length)) + 4;

  const rowOf = (entry: Entry) => make.row([make.cell(width, toggle(entry)), arrow(entry, -1), arrow(entry, 1)]);

  const table = items.length === 0 ? make.note(NO_WIDGETS) : make.column(items.map(rowOf));

  return make.column([make.area(undefined, [tabs]), make.area(SETTINGS_TITLE, settings), make.area(WIDGETS_TITLE, [table])]);
}
