import { D7 } from "./status.ts";

const BORDER = 2;
const COLUMNS = { folder: 9, branch: 9, context: 10, fiveHour: 8, sevenDay: 10 };
const RABBIT_2_COLUMNS = 2 + 1 + 1 + BORDER;

export const W = COLUMNS.folder + COLUMNS.branch + COLUMNS.context + COLUMNS.fiveHour + COLUMNS.sevenDay;
export const WR = W + RABBIT_2_COLUMNS;
export const SPACER = { type: "Box", props: { flexGrow: 1 } };
export const SITE_TEXT = { type: "Text", children: ["site"] };

export const cell = (text: string, color?: string) => ({
  type: "Box",
  props: color === undefined ? { borderStyle: "round" } : { borderStyle: "round", borderColor: color },
  children: [{ type: "Text", props: color === undefined ? { wrap: "truncate-end" } : { color, wrap: "truncate-end" }, children: [text] }],
});

export const FIELDS = [cell("\u{1F4C2} proj"), cell("\u{2387} main"), cell("\u{1F5C3}\u{FE0F} 42%", "green"), cell("\u{1F554} 85%", "yellow"), cell(`${D7} 95%`, "red")];
