import { atom, derive } from "claude-code";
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

const tabAtom = atom({ plugin: "widget-space", key: "tab" } as const, "toolbar");

/** The places the user renders, checked like the stored value (`readEnabled`). */
export const enabledView = derive([enabledAtom], readEnabled);

/** The items of the row above the prompt. */
export const rowView = derive([widgetsAtom, hiddenAtom, orderAtom, spacersAtom], (widgets, hidden, order, spacers) => rowItems(widgets, hidden, order, readSpacers(spacers)));

/** The status line's text and, with a statusbar spacer, its left/right split; both honor the separator choice. */
export const statusView = derive([widgetsAtom, hiddenAtom, orderAtom, spacersAtom, separatorAtom], (widgets, hidden, order, spacers, separator) => ({
  line: statusText(widgets, hidden, order, readSeparator(separator)),
  split: statusSplit(widgets, hidden, order, readSpacers(spacers), readSeparator(separator)),
}));

/** The prompt hint's tail. */
export const hintView = derive([widgetsAtom, hiddenAtom, orderAtom], hintText);

/** The menu's open tab, its rows and the statusbar separator choice. */
export const menuView = derive([widgetsAtom, hiddenAtom, orderAtom, tabAtom, spacersAtom, separatorAtom], (widgets, hidden, order, stored, spacers, separator) => {
  const tab = isCategory(stored) ? stored : "toolbar";

  return { tab, items: menuItems(widgets, hidden, order, tab, readSpacers(spacers)), separator: readSeparator(separator) };
});
