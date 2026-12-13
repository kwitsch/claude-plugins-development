import { atom, derive } from "claude-code";
import { readEnabled } from "./layout/enabled.js";
import { readSpacers } from "./layout/spacer.js";
import { hintText, menuItems, rowItems, statusSplit, statusText } from "./view.js";

const widgetsAtom = atom({ plugin: "widget-space", key: "widgets" } as const, []);

const hiddenAtom = atom({ plugin: "widget-space", key: "hidden" } as const, []);

const orderAtom = atom({ plugin: "widget-space", key: "order" } as const, []);

/** Places the user renders (mirror of $.store "enabled"); the initial is `readEnabled`'s default. */
export const enabledAtom = atom({ plugin: "widget-space", key: "enabled" } as const, readEnabled(undefined));

const spacersAtom = atom({ plugin: "widget-space", key: "spacers" } as const, readSpacers(undefined));

const tabAtom = atom({ plugin: "widget-space", key: "tab" } as const, "toolbar");

/** The items of the row above the prompt. */
export const rowView = derive([widgetsAtom, hiddenAtom, orderAtom, spacersAtom], rowItems);

/** The status line's text and, with a statusbar spacer, its left/right split. */
export const statusView = derive([widgetsAtom, hiddenAtom, orderAtom, spacersAtom], (widgets, hidden, order, spacers) => ({
  line: statusText(widgets, hidden, order),
  split: statusSplit(widgets, hidden, order, spacers),
}));

/** The prompt hint's tail. */
export const hintView = derive([widgetsAtom, hiddenAtom, orderAtom], hintText);

/** The menu's open tab and its rows. */
export const menuView = derive([widgetsAtom, hiddenAtom, orderAtom, tabAtom, spacersAtom], (widgets, hidden, order, tab, spacers) => ({
  tab,
  items: menuItems(widgets, hidden, order, tab, spacers),
}));
