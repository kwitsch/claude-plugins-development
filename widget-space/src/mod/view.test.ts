import { describe, expect, it } from "vitest";
import type { Widget, WidgetPart } from "./registry.ts";
import { hintText, menuItems, rowItems, statusText } from "./view.ts";

const EFFORT: Widget = { plugin: "jevfort", id: "effort", title: "Effort band", category: "AbovePrompt", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }, { text: "medium ", bold: false }, { text: "high", dim: true }] };

const EMPTY: Widget = { plugin: "jevfort", id: "empty", title: "Empty", category: "AbovePrompt", kind: "statustext", parts: [] };

const HEADLESS: Widget = { plugin: "decide", id: "headless", title: "Headless", category: "AbovePrompt", kind: "button", label: "Headless ✔️", press: { tool: "mcp__decide__headless", input: { mode: "off" } } };

const OTHER: Widget = { plugin: "x", id: "btn", title: "Other", category: "AbovePrompt", kind: "button", label: "Other", press: { tool: "mcp__x__y" } };

const LOW: Widget = { plugin: "taskflow", id: "low", title: "Low", category: "Statusbar", kind: "statustext", parts: [{ text: "low", color: "green" }] };

const MID: Widget = { plugin: "taskflow", id: "mid", title: "Mid", category: "Statusbar", kind: "statustext", parts: [{ text: "mid", color: "yellow", bold: true }] };

const PLAIN: Widget = { plugin: "taskflow", id: "plain", title: "Plain", category: "Statusbar", kind: "statustext", parts: [{ text: "x " }, { text: "y", dim: true }] };

const QUIET: Widget = { plugin: "taskflow", id: "quiet", title: "Quiet", category: "Statusbar", kind: "statustext", parts: [] };

const MODE: Widget = { plugin: "decide", id: "mode", title: "Mode", category: "PromptHint", kind: "infotext", text: "plan" };

const CTX: Widget = { plugin: "jevfort", id: "ctx", title: "Context", category: "PromptHint", kind: "infotext", text: "ctx 40%" };

const BLANK: Widget = { plugin: "jevfort", id: "blank", title: "Blank", category: "PromptHint", kind: "infotext", text: "" };

const ofColor = (color: WidgetPart["color"]): Widget => ({ plugin: "taskflow", id: "c", title: "C", category: "Statusbar", kind: "statustext", parts: [{ text: "a", color }] });

describe("rowItems", () => {
  it("keeps the visible widgets in order, drops hidden ones and empty statustexts, and maps the part styles", () => {
    expect(rowItems([EFFORT, EMPTY, HEADLESS, OTHER], ["x/btn"], [])).toEqual([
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

  it("draws only AbovePrompt widgets, in the saved order", () => {
    expect(rowItems([LOW, EFFORT, MODE, HEADLESS], [], ["decide/headless"]).map((i) => i.ref)).toEqual(["decide/headless", "jevfort/effort"]);
  });

  it("is empty when every widget is hidden", () => {
    expect(rowItems([HEADLESS], ["decide/headless"], [])).toEqual([]);
  });
});

describe("menuItems", () => {
  it("lists the widgets of one place with their state and their edges, hidden ones included", () => {
    expect(menuItems([EFFORT, LOW, HEADLESS, MODE], ["decide/headless"], [], "AbovePrompt")).toEqual([
      { ref: "jevfort/effort", label: "✔️ Effort band (jevfort)", isFirst: true, isLast: false },
      { ref: "decide/headless", label: "✖️ Headless (decide)", isFirst: false, isLast: true },
    ]);
  });

  it("lists a place in the saved order", () => {
    expect(menuItems([LOW, EFFORT, MID], [], ["taskflow/mid"], "Statusbar")).toEqual([
      { ref: "taskflow/mid", label: "✔️ Mid (taskflow)", isFirst: true, isLast: false },
      { ref: "taskflow/low", label: "✔️ Low (taskflow)", isFirst: false, isLast: true },
    ]);
  });

  it("marks a single widget as first and last", () => {
    expect(menuItems([MODE], [], [], "PromptHint")).toEqual([{ ref: "decide/mode", label: "✔️ Mode (decide)", isFirst: true, isLast: true }]);
  });

  it("is empty for a place without widgets", () => {
    expect(menuItems([EFFORT], [], [], "PromptHint")).toEqual([]);
  });
});

describe("statusText", () => {
  it("encodes each styled part as SGR and joins the widgets with a space", () => {
    expect(statusText([LOW, MID], [], [])).toBe("\u001b[32mlow\u001b[0m \u001b[1;33mmid\u001b[0m");
  });

  it("leaves an unstyled part bare and concatenates a widget's parts", () => {
    expect(statusText([PLAIN], [], [])).toBe("x \u001b[2my\u001b[0m");
  });

  it("writes bold, dim and the color in that order", () => {
    expect(statusText([{ ...LOW, parts: [{ text: "a", color: "red", bold: true, dim: true }] }], [], [])).toBe("\u001b[1;2;31ma\u001b[0m");
  });

  const colors: Array<[WidgetPart["color"], string]> = [
    ["black", "\u001b[30ma\u001b[0m"],
    ["red", "\u001b[31ma\u001b[0m"],
    ["green", "\u001b[32ma\u001b[0m"],
    ["yellow", "\u001b[33ma\u001b[0m"],
    ["blue", "\u001b[34ma\u001b[0m"],
    ["magenta", "\u001b[35ma\u001b[0m"],
    ["cyan", "\u001b[36ma\u001b[0m"],
    ["white", "\u001b[37ma\u001b[0m"],
    ["gray", "\u001b[90ma\u001b[0m"],
  ];

  it.each(colors)("encodes %s", (color, want) => {
    expect(statusText([ofColor(color)], [], [])).toBe(want);
  });

  it("drops hidden widgets, empty ones and other places' widgets", () => {
    expect(statusText([LOW, QUIET, MID, EFFORT], ["taskflow/mid"], [])).toBe("\u001b[32mlow\u001b[0m");
  });

  it("follows the saved order", () => {
    expect(statusText([LOW, MID], [], ["taskflow/mid"])).toBe("\u001b[1;33mmid\u001b[0m \u001b[32mlow\u001b[0m");
  });

  it("is undefined when there is nothing to show", () => {
    expect(statusText([EFFORT, QUIET], [], [])).toBeUndefined();
    expect(statusText([LOW], ["taskflow/low"], [])).toBeUndefined();
  });
});

describe("hintText", () => {
  it("joins the infotexts with a middle dot, dropping empty ones and other places' widgets", () => {
    expect(hintText([MODE, BLANK, CTX, EFFORT], [], [])).toBe("plan · ctx 40%");
  });

  it("drops hidden infotexts and follows the saved order", () => {
    expect(hintText([MODE, CTX], ["decide/mode"], [])).toBe("ctx 40%");
    expect(hintText([MODE, CTX], [], ["jevfort/ctx"])).toBe("ctx 40% · plan");
  });

  it("is undefined when there is nothing to show", () => {
    expect(hintText([BLANK, EFFORT], [], [])).toBeUndefined();
  });
});
