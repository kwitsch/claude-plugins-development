import { describe, expect, it } from "vitest";
import { SETTINGS_TITLE, WIDGETS_TITLE } from "../layout/areas.js";
import { enableKey } from "../layout/enabled.js";
import { menuKey, moveKey, tabKey } from "../layout/keys.js";
import { NO_WIDGETS } from "../layout/texts.js";
import { paneTree } from "./pane.js";
import type { PaneMakers } from "./pane.js";

type Node = { t: "button"; key: string; label: string; variant?: "primary"; dimColor?: true } | { t: "note"; text: string } | { t: "row" | "column"; children: Array<Node> } | { t: "area"; title: string | undefined; children: Array<Node> } | { t: "cell"; width: number; child: Node };

type AreaNode = Extract<Node, { t: "area" }>;

const make: PaneMakers<Node> = {
  button: (props) => ({ t: "button", ...props }),
  note: (text) => ({ t: "note", text }),
  row: (children) => ({ t: "row", children }),
  column: (children) => ({ t: "column", children }),
  area: (title, children) => ({ t: "area", title, children }),
  cell: (width, child) => ({ t: "cell", width, child }),
};

const ENTRIES = [
  { ref: "a/one", label: "✔️ One (a)", isFirst: true, isLast: false },
  { ref: "b/two", label: "✖️ Two (b)", isFirst: false, isLast: false },
  { ref: "c/three", label: "✔️ Three (c)", isFirst: false, isLast: true },
];

const arrow = (ref: string, by: -1 | 1, dim: boolean): Node => (dim ? { t: "button", key: moveKey(ref, by), label: by === -1 ? "↑" : "↓", dimColor: true } : { t: "button", key: moveKey(ref, by), label: by === -1 ? "↑" : "↓" });

function areasOf(tree: Node): Array<AreaNode> {
  if (tree.t !== "column") {
    throw new Error("the pane is not a column");
  }

  return tree.children.map((child) => {
    if (child.t !== "area") {
      throw new Error("a child of the pane is not an area");
    }

    return child;
  });
}

describe("paneTree", () => {
  it("is a column of three areas: the tab row untitled, then Settings and Widgets", () => {
    const tree = paneTree({ tab: "toolbar", items: ENTRIES, enabled: ["toolbar"], separator: true, border: true }, make);

    expect(areasOf(tree).map((area) => area.title)).toEqual([undefined, SETTINGS_TITLE, WIDGETS_TITLE]);
  });

  it("holds the tab row in the Tabs area, the active tab primary and the others dim", () => {
    const [tabs] = areasOf(paneTree({ tab: "statusbar", items: ENTRIES, enabled: [], separator: true, border: true }, make));

    expect(tabs?.children).toEqual([
      {
        t: "row",
        children: [
          { t: "button", key: tabKey("toolbar"), label: "Toolbar", dimColor: true },
          { t: "button", key: tabKey("statusbar"), label: "Statusbar", variant: "primary" },
          { t: "button", key: tabKey("infobar"), label: "Infobar", dimColor: true },
        ],
      },
    ]);
  });

  const borderRows: Array<[boolean, string]> = [
    [true, "✔️ Border"],
    [false, "✖️ Border"],
  ];

  it.each(borderRows)("holds the Show checkbox and the Border checkbox in the Toolbar tab's Settings area (border %s)", (border, label) => {
    const on = areasOf(paneTree({ tab: "toolbar", items: ENTRIES, enabled: ["toolbar"], separator: true, border }, make))[1];

    const off = areasOf(paneTree({ tab: "toolbar", items: ENTRIES, enabled: [], separator: true, border }, make))[1];

    expect(on?.children).toEqual([
      { t: "button", key: enableKey("toolbar"), label: "✔️ Show Toolbar" },
      { t: "button", key: "s:border", label },
    ]);

    expect(off?.children).toEqual([
      { t: "button", key: enableKey("toolbar"), label: "✖️ Show Toolbar" },
      { t: "button", key: "s:border", label },
    ]);
  });

  const separatorRows: Array<[boolean, string]> = [
    [true, "✔️ Separator"],
    [false, "✖️ Separator"],
  ];

  it.each(separatorRows)("holds the Separator checkbox after the Show checkbox in the Statusbar tab's Settings area (separator %s)", (separator, label) => {
    const settings = areasOf(paneTree({ tab: "statusbar", items: ENTRIES, enabled: ["statusbar"], separator, border: true }, make))[1];

    expect(settings?.children).toEqual([
      { t: "button", key: enableKey("statusbar"), label: "✔️ Show Statusbar" },
      { t: "button", key: "s:separator", label },
    ]);
  });

  it("holds only the Show checkbox in the Infobar tab's Settings area, with neither Border nor Separator", () => {
    const settings = areasOf(paneTree({ tab: "infobar", items: ENTRIES, enabled: ["infobar"], separator: true, border: true }, make))[1];

    expect(settings?.children).toEqual([{ t: "button", key: enableKey("infobar"), label: "✔️ Show Infobar" }]);

    const serialized = JSON.stringify(paneTree({ tab: "infobar", items: ENTRIES, enabled: ["infobar"], separator: true, border: true }, make));

    expect(serialized).not.toContain("s:separator");

    expect(serialized).not.toContain("s:border");
  });

  it("omits s:border from Statusbar and s:separator from Toolbar", () => {
    expect(JSON.stringify(paneTree({ tab: "statusbar", items: ENTRIES, enabled: ["statusbar"], separator: true, border: true }, make))).not.toContain("s:border");

    expect(JSON.stringify(paneTree({ tab: "toolbar", items: ENTRIES, enabled: ["toolbar"], separator: true, border: true }, make))).not.toContain("s:separator");
  });

  it("holds one row per entry in the Widgets area: a fixed-width toggle cell, then up and down", () => {
    const widgets = areasOf(paneTree({ tab: "toolbar", items: ENTRIES, enabled: ["toolbar"], separator: true, border: true }, make))[2];

    const width = Array.from("✔️ Three (c)").length + 4;

    const rowOf = (ref: string, label: string, up: boolean, down: boolean): Node => ({ t: "row", children: [{ t: "cell", width, child: { t: "button", key: menuKey(ref), label } }, arrow(ref, -1, up), arrow(ref, 1, down)] });

    expect(widgets?.children).toEqual([{ t: "column", children: [rowOf("a/one", "✔️ One (a)", true, false), rowOf("b/two", "✖️ Two (b)", false, false), rowOf("c/three", "✔️ Three (c)", false, true)] }]);
  });

  it("holds only the note in the Widgets area when there are no entries", () => {
    const widgets = areasOf(paneTree({ tab: "infobar", items: [], enabled: ["infobar"], separator: true, border: true }, make))[2];

    expect(widgets?.children).toEqual([{ t: "note", text: NO_WIDGETS }]);
  });

  it("draws no Close button and no dismiss role", () => {
    const withEntries = JSON.stringify(paneTree({ tab: "toolbar", items: ENTRIES, enabled: ["toolbar"], separator: true, border: true }, make));

    const empty = JSON.stringify(paneTree({ tab: "infobar", items: [], enabled: [], separator: true, border: true }, make));

    for (const text of [withEntries, empty]) {
      expect(text).not.toContain("m:close");

      expect(text).not.toContain("dismiss");
    }
  });
});
