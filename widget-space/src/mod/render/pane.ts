import { enableKey } from "../layout/enabled.js";
import { CLOSE_KEY, menuKey, moveKey, tabKey } from "../layout/keys.js";
import { CATEGORIES } from "../layout/places.js";
import { ENABLE_LABEL, NO_WIDGETS } from "../layout/texts.js";

type Category = (typeof CATEGORIES)[number];

type Entry = { ref: string; label: string; isFirst: boolean; isLast: boolean };

type ButtonProps = { key: string; label: string; variant?: "primary"; dimColor?: true; role?: "dismiss" };

/** The node makers the pane is drawn with: closures over the host's `Box`, `Text` and `Button` factories, built in `register.ts`. */
export type PaneMakers<N> = { button: (props: ButtonProps) => N; note: (text: string) => N; row: (children: Array<N>) => N; column: (children: Array<N>) => N };

/**
 * The `/widgets` pane: the tab row, the active place's checkbox, one row per entry (toggle, up, down) and Close.
 *
 * @param view - The active tab, its entries and the enabled places.
 * @param make - The node makers.
 * @returns The pane node.
 */
export function paneTree<N>(view: { tab: Category; items: ReadonlyArray<Entry>; enabled: ReadonlyArray<Category> }, make: PaneMakers<N>) {
  const { tab, items, enabled } = view;

  const label = (c: Category) => `${c[0].toUpperCase()}${c.slice(1)}`;

  const tabs = make.row(CATEGORIES.map((c) => make.button(c === tab ? { key: tabKey(c), label: label(c), variant: "primary" } : { key: tabKey(c), label: label(c), dimColor: true })));

  const check = make.button({ key: enableKey(tab), label: `${enabled.includes(tab) ? "✔️" : "✖️"} ${ENABLE_LABEL} ${label(tab)}` });

  const arrow = (entry: Entry, by: -1 | 1) => {
    const key = moveKey(entry.ref, by);

    const label = by === -1 ? "↑" : "↓";

    return (by === -1 ? entry.isFirst : entry.isLast) ? make.button({ key, label, dimColor: true }) : make.button({ key, label });
  };

  const rows = items.length === 0 ? [make.note(NO_WIDGETS)] : items.map((entry) => make.row([make.button({ key: menuKey(entry.ref), label: entry.label }), arrow(entry, -1), arrow(entry, 1)]));

  return make.column([tabs, check, ...rows, make.button({ key: CLOSE_KEY, label: "Close", role: "dismiss" })]);
}
