import { describe, expect, it } from "vitest";
import { SETTINGS_TITLE, TABS_TITLE, WIDGETS_TITLE } from "../layout/areas.js";
import { enableKey } from "../layout/enabled.js";
import { menuKey, moveKey, tabKey } from "../layout/keys.js";
import { NO_WIDGETS } from "../layout/texts.js";
import { paneTree } from "./pane.js";
import type { PaneMakers } from "./pane.js";

type Node = { t: "button"; key: string; label: string; variant?: "primary"; dimColor?: true } | { t: "note"; text: string } | { t: "row" | "column"; children: Array<Node> } | { t: "area"; title: string; children: Array<Node> };

type AreaNode = Extract<Node, { t: "area" }>;

const make: PaneMakers<Node> = {
  button: (props) => ({ t: "button", ...props }),
  note: (text) => ({ t: "note", text }),
  row: (children) => ({ t: "row", children }),
  column: (children) => ({ t: "column", children }),
  area: (title, children) => ({ t: "area", title, children }),
};

const ENTRIES = [
  { ref: "a/one", label: "✔️ One (a)", isFirst: true, isLast: false },
  { ref: "b/two", label: "✖️ Two (b)", isFirst: false, isLast: false },
  { ref: "c/three", label: "✔️ Three (c)", isFirst: false, isLast: true },
];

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
  it("is a column of three areas titled Tabs, Settings and Widgets, in that order", () => {
    const tree = paneTree({ tab: "toolbar", items: ENTRIES, enabled: ["toolbar"] }, make);

    expect(areasOf(tree).map((area) => area.title)).toEqual([TABS_TITLE, SETTINGS_TITLE, WIDGETS_TITLE]);
  });

  it("holds the tab row in the Tabs area, the active tab primary and the others dim", () => {
    const [tabs] = areasOf(paneTree({ tab: "statusbar", items: ENTRIES, enabled: [] }, make));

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

  it("holds only the active place's checkbox in the Settings area, its state glyph following enabled", () => {
    const on = areasOf(paneTree({ tab: "statusbar", items: ENTRIES, enabled: ["statusbar"] }, make))[1];

    const off = areasOf(paneTree({ tab: "statusbar", items: ENTRIES, enabled: ["toolbar"] }, make))[1];

    expect(on?.children).toHaveLength(1);

    expect(off?.children).toHaveLength(1);

    const onBox = on?.children[0];

    const offBox = off?.children[0];

    expect(onBox?.t === "button" && onBox.key).toBe(enableKey("statusbar"));

    expect(offBox?.t === "button" && offBox.key).toBe(enableKey("statusbar"));

    expect(onBox?.t === "button" && onBox.label.startsWith("✔️")).toBe(true);

    expect(offBox?.t === "button" && offBox.label.startsWith("✖️")).toBe(true);

    expect(onBox).not.toEqual(offBox);
  });

  it("holds the entries in the Widgets area as one row of three columns whose i-th children are entry i's toggle, up and down", () => {
    const widgets = areasOf(paneTree({ tab: "toolbar", items: ENTRIES, enabled: ["toolbar"] }, make))[2];

    expect(widgets?.children).toEqual([
      {
        t: "row",
        children: [
          {
            t: "column",
            children: [
              { t: "button", key: menuKey("a/one"), label: "✔️ One (a)" },
              { t: "button", key: menuKey("b/two"), label: "✖️ Two (b)" },
              { t: "button", key: menuKey("c/three"), label: "✔️ Three (c)" },
            ],
          },
          {
            t: "column",
            children: [
              { t: "button", key: moveKey("a/one", -1), label: "↑", dimColor: true },
              { t: "button", key: moveKey("b/two", -1), label: "↑" },
              { t: "button", key: moveKey("c/three", -1), label: "↑" },
            ],
          },
          {
            t: "column",
            children: [
              { t: "button", key: moveKey("a/one", 1), label: "↓" },
              { t: "button", key: moveKey("b/two", 1), label: "↓" },
              { t: "button", key: moveKey("c/three", 1), label: "↓", dimColor: true },
            ],
          },
        ],
      },
    ]);
  });

  it("holds only the note in the Widgets area when there are no entries", () => {
    const widgets = areasOf(paneTree({ tab: "infobar", items: [], enabled: ["infobar"] }, make))[2];

    expect(widgets?.children).toEqual([{ t: "note", text: NO_WIDGETS }]);
  });

  it("draws no Close button and no dismiss role", () => {
    const withEntries = JSON.stringify(paneTree({ tab: "toolbar", items: ENTRIES, enabled: ["toolbar"] }, make));

    const empty = JSON.stringify(paneTree({ tab: "infobar", items: [], enabled: [] }, make));

    for (const text of [withEntries, empty]) {
      expect(text).not.toContain("m:close");

      expect(text).not.toContain("dismiss");
    }
  });
});
