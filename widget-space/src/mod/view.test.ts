import { describe, expect, it } from "vitest";
import type { Widget } from "./registry.ts";
import { CLOSE_KEY, menuItems, menuKey, readKey, rowItems, rowKey } from "./view.ts";

const EFFORT: Widget = { plugin: "jevfort", id: "effort", title: "Effort band", category: "AbovePrompt", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }, { text: "medium ", bold: false }, { text: "high", dim: true }] };

const EMPTY: Widget = { plugin: "jevfort", id: "empty", title: "Empty", category: "AbovePrompt", kind: "statustext", parts: [] };

const HEADLESS: Widget = { plugin: "decide", id: "headless", title: "Headless", category: "AbovePrompt", kind: "button", label: "Headless ✔️", press: { tool: "mcp__decide__headless", input: { mode: "off" } } };

const OTHER: Widget = { plugin: "x", id: "btn", title: "Other", category: "AbovePrompt", kind: "button", label: "Other", press: { tool: "mcp__x__y" } };

describe("keys", () => {
  it("are pinned literals", () => {
    expect(rowKey("decide/headless")).toBe("w:decide/headless");
    expect(menuKey("decide/headless")).toBe("m:decide/headless");
    expect(CLOSE_KEY).toBe("m:close");
  });

  const rows: Array<[string, ReturnType<typeof readKey>]> = [
    ["w:decide/headless", { kind: "row", ref: "decide/headless" }],
    ["m:decide/headless", { kind: "menu", ref: "decide/headless" }],
    ["m:close", { kind: "close" }],
    ["w:noslash", undefined],
    ["x:decide/headless", undefined],
    ["headless", undefined],
  ];

  it.each(rows)("readKey(%j)", (element, want) => {
    expect(readKey(element)).toEqual(want);
  });
});

describe("rowItems", () => {
  it("keeps the visible widgets in order, drops hidden ones and empty statustexts, and maps the part styles", () => {
    expect(rowItems([EFFORT, EMPTY, HEADLESS, OTHER], ["x/btn"])).toEqual([
      {
        kind: "statustext",
        ref: "jevfort/effort",
        parts: [
          { text: "low ", style: { color: "blue", bold: true } },
          { text: "medium ", style: {} },
          { text: "high", style: { dimColor: true } },
        ],
      },
      { kind: "button", ref: "decide/headless", label: "Headless ✔️" },
    ]);
  });

  it("is empty when every widget is hidden", () => {
    expect(rowItems([HEADLESS], ["decide/headless"])).toEqual([]);
  });
});

describe("menuItems", () => {
  it("lists every registered widget with its state, hidden ones included", () => {
    expect(menuItems([EFFORT, HEADLESS], ["decide/headless"])).toEqual([
      { ref: "jevfort/effort", label: "✔️ Effort band (jevfort)" },
      { ref: "decide/headless", label: "✖️ Headless (decide)" },
    ]);
  });
});
