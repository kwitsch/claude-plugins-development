import { atom, derive } from "claude-code";
import { readBorder } from "../layout/border.js";
import { readEnabled } from "../layout/enabled.js";
import { isCategory } from "../layout/places.js";
import { readSeparator } from "../layout/separator.js";
import { readSpacers } from "../layout/spacer.js";
import { hintText, menuItems, rowItems, statusSplit, statusText } from "./view.js";

const widgetsAtom = atom({ plugin: "widget-space", key: "widgets" } as const, []);

const hiddenAtom = atom({ plugin: "widget-space", key: "hidden" } as const, []);

const orderAtom = atom({ plugin: "widget-space", key: "order" } as const, []);

const enabledAtom = atom({ plugin: "widget-space", key: "enabled" } as const, readEnabled(undefined));

const spacersAtom = atom({ plugin: "widget-space", key: "spacers" } as const, readSpacers(undefined));

const separatorAtom = atom({ plugin: "widget-space", key: "separator" } as const, readSeparator(undefined));

const borderAtom = atom({ plugin: "widget-space", key: "border" } as const, readBorder(undefined));

const tabAtom = atom({ plugin: "widget-space", key: "tab" } as const, "toolbar");

/** The places the user renders, checked like the stored value (`readEnabled`). */
export const enabledView = derive([enabledAtom], readEnabled);

/** The items of the row above the prompt and whether its round border is on. */
export const rowView = derive([widgetsAtom, hiddenAtom, orderAtom, spacersAtom, borderAtom], (widgets, hidden, order, spacers, border) => ({
  items: rowItems(widgets, hidden, order, readSpacers(spacers)),
  border: readBorder(border),
}));

/** The status line's text and, with a statusbar spacer, its left/right split; both honor the separator choice. */
export const statusView = derive([widgetsAtom, hiddenAtom, orderAtom, spacersAtom, separatorAtom], (widgets, hidden, order, spacers, separator) => ({
  line: statusText(widgets, hidden, order, readSeparator(separator)),
  split: statusSplit(widgets, hidden, order, readSpacers(spacers), readSeparator(separator)),
}));

/** The prompt hint's tail. */
export const hintView = derive([widgetsAtom, hiddenAtom, orderAtom], hintText);

/** The menu's open tab, its rows, the statusbar separator choice and the toolbar border choice. */
export const menuView = derive([widgetsAtom, hiddenAtom, orderAtom, tabAtom, spacersAtom, separatorAtom, borderAtom], (widgets, hidden, order, stored, spacers, separator, border) => {
  const tab = isCategory(stored) ? stored : "toolbar";

  return { tab, items: menuItems(widgets, hidden, order, tab, readSpacers(spacers)), separator: readSeparator(separator), border: readBorder(border) };
});
