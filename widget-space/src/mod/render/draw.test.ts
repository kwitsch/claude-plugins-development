import { describe, expect, it } from "vitest";
import { rowTree, statusTree } from "./draw.js";
import type { Makers } from "./draw.js";

type Node = { t: "text"; text: string; style: object } | { t: "button"; ref: string; label: string } | { t: "filler" } | { t: "row" | "column"; children: Array<Node> };

const make: Makers<Node> = {
  text: (part) => ({ t: "text", text: part.text, style: part.style }),
  button: (ref, label) => ({ t: "button", ref, label }),
  filler: () => ({ t: "filler" }),
  row: (children) => ({ t: "row", children }),
  column: (children) => ({ t: "column", children }),
};

const GAP: Node = { t: "text", text: " ", style: {} };

describe("rowTree", () => {
  it("draws a part per text, a button per button and a filler per spacer, a gap between items", () => {
    expect(
      rowTree(
        [
          { kind: "statustext", ref: "a/x", parts: [{ text: "a", style: { color: "green" } }, { text: "b", style: {} }] },
          { kind: "spacer", ref: "widget-space/toolbar-spacer" },
          { kind: "button", ref: "d/h", label: "H" },
        ],
        make,
      ),
    ).toEqual({
      t: "row",
      children: [{ t: "text", text: "a", style: { color: "green" } }, { t: "text", text: "b", style: {} }, GAP, { t: "filler" }, GAP, { t: "button", ref: "d/h", label: "H" }],
    });
  });

  it("draws the items without a spacer as before", () => {
    expect(rowTree([{ kind: "button", ref: "d/h", label: "H" }, { kind: "statustext", ref: "a/x", parts: [{ text: "a", style: { bold: true } }] }], make)).toEqual({
      t: "row",
      children: [{ t: "button", ref: "d/h", label: "H" }, GAP, { t: "text", text: "a", style: { bold: true } }],
    });
  });

  it("draws an empty row for no items", () => {
    expect(rowTree([], make)).toEqual({ t: "row", children: [] });
  });
});

describe("statusTree", () => {
  const split = { left: [{ text: "l", style: {} }], right: [{ text: "r", style: { bold: true as const } }] };

  const row: Node = { t: "row", children: [{ t: "text", text: "l", style: {} }, { t: "filler" }, { t: "text", text: "r", style: { bold: true } }] };

  it("puts the widget row under the status line node", () => {
    const top: Node = { t: "text", text: "status", style: {} };

    expect(statusTree(top, split, make)).toEqual({ t: "column", children: [top, row] });
  });

  it("draws only the widget row without a status line node", () => {
    expect(statusTree(null, split, make)).toEqual(row);
    expect(statusTree(undefined, split, make)).toEqual(row);
  });

  it("starts with the filler when the left side is empty", () => {
    expect(statusTree(null, { left: [], right: [{ text: "r", style: {} }] }, make)).toEqual({ t: "row", children: [{ t: "filler" }, { t: "text", text: "r", style: {} }] });
  });
});
