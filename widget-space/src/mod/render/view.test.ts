import { describe, expect, it } from "vitest";
import type { Widget, WidgetPart } from "../registry/registry.js";
import { hintText, menuItems, rowItems, statusSplit, statusText } from "./view.js";

const TOOLBAR_SPACER = "widget-space/toolbar-spacer";

const STATUSBAR_SPACER = "widget-space/statusbar-spacer";

const EFFORT: Widget = { plugin: "jevfort", id: "effort", title: "Effort band", category: "toolbar", kind: "statustext", parts: [{ text: "low ", color: "blue", bold: true }, { text: "medium ", bold: false }, { text: "high", dim: true }] };

const EMPTY: Widget = { plugin: "jevfort", id: "empty", title: "Empty", category: "toolbar", kind: "statustext", parts: [] };

const HEADLESS: Widget = { plugin: "decide", id: "headless", title: "Headless", category: "toolbar", kind: "button", label: "Headless ✔️", press: { tool: "mcp__decide__headless", input: { mode: "off" } } };

const OTHER: Widget = { plugin: "x", id: "btn", title: "Other", category: "toolbar", kind: "button", label: "Other", press: { tool: "mcp__x__y" } };

const BOX_ON: Widget = { plugin: "decide", id: "on", title: "On box", category: "toolbar", kind: "checkbox", label: "Run", checked: true, onChanged: { tool: "mcp__decide__toggle" } };

const BOX_OFF: Widget = { plugin: "decide", id: "off", title: "Off box", category: "toolbar", kind: "checkbox", label: "Skip", checked: false, onChanged: { tool: "mcp__decide__toggle", input: { scope: "a" } } };

const LOW: Widget = { plugin: "taskflow", id: "low", title: "Low", category: "statusbar", kind: "statustext", parts: [{ text: "low", color: "green" }] };

const MID: Widget = { plugin: "taskflow", id: "mid", title: "Mid", category: "statusbar", kind: "statustext", parts: [{ text: "mid", color: "yellow", bold: true }] };

const PLAIN: Widget = { plugin: "taskflow", id: "plain", title: "Plain", category: "statusbar", kind: "statustext", parts: [{ text: "x " }, { text: "y", dim: true }] };

const QUIET: Widget = { plugin: "taskflow", id: "quiet", title: "Quiet", category: "statusbar", kind: "statustext", parts: [] };

const MODE: Widget = { plugin: "decide", id: "mode", title: "Mode", category: "infobar", kind: "infotext", text: "plan" };

const CTX: Widget = { plugin: "jevfort", id: "ctx", title: "Context", category: "infobar", kind: "infotext", text: "ctx 40%" };

const BLANK: Widget = { plugin: "jevfort", id: "blank", title: "Blank", category: "infobar", kind: "infotext", text: "" };

const spacerRows = (category: "toolbar" | "statusbar" | "infobar") => menuItems([EFFORT, HEADLESS, LOW, MID, MODE], [], [], category, ["toolbar", "statusbar"]).filter((i) => i.label.endsWith("Spacer (widget-space)"));

const ofColor = (color: WidgetPart["color"]): Widget => ({ plugin: "taskflow", id: "c", title: "C", category: "statusbar", kind: "statustext", parts: [{ text: "a", color }] });

describe("rowItems", () => {
  it("keeps the visible widgets in order, drops hidden ones and empty statustexts, and maps the part styles", () => {
    expect(rowItems([EFFORT, EMPTY, HEADLESS, OTHER], ["x/btn"], [], [])).toEqual([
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

  it("draws only toolbar widgets, in the saved order", () => {
    expect(rowItems([LOW, EFFORT, MODE, HEADLESS], [], ["decide/headless"], []).map((i) => i.ref)).toEqual(["decide/headless", "jevfort/effort"]);
  });

  it("is empty when every widget is hidden", () => {
    expect(rowItems([HEADLESS], ["decide/headless"], [], [])).toEqual([]);
  });

  it("puts the toolbar spacer at its slot when it is on", () => {
    const items = rowItems([EFFORT, HEADLESS], [], ["jevfort/effort", TOOLBAR_SPACER, "decide/headless"], ["toolbar"]);

    expect(items.map((i) => i.kind)).toEqual(["statustext", "spacer", "button"]);
    expect(items[1]).toEqual({ kind: "spacer", ref: "widget-space/toolbar-spacer" });
  });

  it("puts the spacer last when its ref is not in the saved order", () => {
    expect(rowItems([EFFORT, HEADLESS], [], [], ["toolbar"]).map((i) => i.ref)).toEqual(["jevfort/effort", "decide/headless", "widget-space/toolbar-spacer"]);
  });

  it("draws no spacer when it is off or only the statusbar's is on", () => {
    expect(rowItems([EFFORT, HEADLESS], [], ["jevfort/effort", TOOLBAR_SPACER, "decide/headless"], []).map((i) => i.kind)).toEqual(["statustext", "button"]);
    expect(rowItems([EFFORT, HEADLESS], [], ["jevfort/effort", TOOLBAR_SPACER, "decide/headless"], ["statusbar"]).map((i) => i.kind)).toEqual(["statustext", "button"]);
  });

  it("is empty when the spacer would be the only item", () => {
    expect(rowItems([HEADLESS], ["decide/headless"], [], ["toolbar"])).toEqual([]);
    expect(rowItems([], [], [], ["toolbar"])).toEqual([]);
    expect(rowItems([EMPTY], [], [], ["toolbar"])).toEqual([]);
  });

  it("keeps the spacer when the widget after it is hidden", () => {
    expect(rowItems([EFFORT, HEADLESS], ["decide/headless"], ["jevfort/effort", TOOLBAR_SPACER, "decide/headless"], ["toolbar"]).map((i) => i.ref)).toEqual(["jevfort/effort", "widget-space/toolbar-spacer"]);
  });

  it("draws a checkbox as a button item whose label starts with ✔️ when checked and ✖️ when not", () => {
    expect(rowItems([BOX_ON, BOX_OFF], [], [], [])).toEqual([
      { kind: "button", ref: "decide/on", label: "✔️ Run" },
      { kind: "button", ref: "decide/off", label: "✖️ Skip" },
    ]);
  });

  it("leaves a hidden checkbox out and orders and spaces a checkbox like any widget", () => {
    expect(rowItems([BOX_ON, BOX_OFF, EFFORT], ["decide/on"], [], []).map((i) => i.ref)).toEqual(["decide/off", "jevfort/effort"]);
    expect(rowItems([BOX_ON, EFFORT], [], ["jevfort/effort", TOOLBAR_SPACER, "decide/on"], ["toolbar"]).map((i) => i.kind)).toEqual(["statustext", "spacer", "button"]);
    expect(rowItems([BOX_ON], ["decide/on"], [], ["toolbar"])).toEqual([]);
  });
});

describe("menuItems", () => {
  it("lists the widgets of one place with their state and their edges, hidden ones included, then the place's spacer", () => {
    expect(menuItems([EFFORT, LOW, HEADLESS, MODE], ["decide/headless"], [], "toolbar", [])).toEqual([
      { ref: "jevfort/effort", label: "✔️ Effort band (jevfort)", isFirst: true, isLast: false },
      { ref: "decide/headless", label: "✖️ Headless (decide)", isFirst: false, isLast: false },
      { ref: "widget-space/toolbar-spacer", label: "✖️ Spacer (widget-space)", isFirst: false, isLast: true },
    ]);
  });

  it("lists a place in the saved order", () => {
    expect(menuItems([LOW, EFFORT, MID], [], ["taskflow/mid"], "statusbar", [])).toEqual([
      { ref: "taskflow/mid", label: "✔️ Mid (taskflow)", isFirst: true, isLast: false },
      { ref: "taskflow/low", label: "✔️ Low (taskflow)", isFirst: false, isLast: false },
      { ref: "widget-space/statusbar-spacer", label: "✖️ Spacer (widget-space)", isFirst: false, isLast: true },
    ]);
  });

  it("puts the spacer at its saved slot, so it can be first", () => {
    expect(menuItems([EFFORT, HEADLESS], [], [TOOLBAR_SPACER, "decide/headless"], "toolbar", []).map((i) => [i.ref, i.isFirst, i.isLast])).toEqual([
      ["widget-space/toolbar-spacer", true, false],
      ["decide/headless", false, false],
      ["jevfort/effort", false, true],
    ]);
  });

  it("checks the spacer row when its place's spacer is on, from spacers and not from hidden", () => {
    expect(menuItems([], [], [], "toolbar", ["toolbar"])).toEqual([{ ref: "widget-space/toolbar-spacer", label: "✔️ Spacer (widget-space)", isFirst: true, isLast: true }]);
    expect(menuItems([], [TOOLBAR_SPACER], [], "toolbar", ["toolbar"])[0].label).toBe("✔️ Spacer (widget-space)");
    expect(menuItems([], [], [], "toolbar", ["statusbar"])[0].label).toBe("✖️ Spacer (widget-space)");
    expect(menuItems([], [], [], "statusbar", ["statusbar"])[0].label).toBe("✔️ Spacer (widget-space)");
  });

  it("lists exactly one spacer in the toolbar and the statusbar and none in the infobar", () => {
    expect(spacerRows("toolbar").map((i) => i.ref)).toEqual([TOOLBAR_SPACER]);
    expect(spacerRows("statusbar").map((i) => i.ref)).toEqual([STATUSBAR_SPACER]);
    expect(spacerRows("infobar")).toEqual([]);
  });

  it("marks a single widget as first and last", () => {
    expect(menuItems([MODE], [], [], "infobar", [])).toEqual([{ ref: "decide/mode", label: "✔️ Mode (decide)", isFirst: true, isLast: true }]);
  });

  it("is empty for the infobar without widgets", () => {
    expect(menuItems([EFFORT], [], [], "infobar", [])).toEqual([]);
  });

  it("labels a checkbox by its hide state, not by checked", () => {
    expect(menuItems([BOX_ON, BOX_OFF], ["decide/on"], [], "toolbar", []).slice(0, 2)).toEqual([
      { ref: "decide/on", label: "✖️ On box (decide)", isFirst: true, isLast: false },
      { ref: "decide/off", label: "✔️ Off box (decide)", isFirst: false, isLast: false },
    ]);
  });
});

describe("statusText", () => {
  it("encodes each styled part as SGR and joins the widgets with a dim ` · `", () => {
    expect(statusText([LOW, MID], [], [], true)).toBe("\u001b[32mlow\u001b[0m\u001b[2m · \u001b[0m\u001b[1;33mmid\u001b[0m");
  });

  it("joins the widgets with one plain space when the separator is off", () => {
    expect(statusText([LOW, MID], [], [], false)).toBe("\u001b[32mlow\u001b[0m \u001b[1;33mmid\u001b[0m");
  });

  it("leaves an unstyled part bare and concatenates a widget's parts", () => {
    expect(statusText([PLAIN], [], [], true)).toBe("x \u001b[2my\u001b[0m");
  });

  it("writes bold, dim and the color in that order", () => {
    expect(statusText([{ ...LOW, parts: [{ text: "a", color: "red", bold: true, dim: true }] }], [], [], true)).toBe("\u001b[1;2;31ma\u001b[0m");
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
    expect(statusText([ofColor(color)], [], [], true)).toBe(want);
  });

  it("drops hidden widgets, empty ones and other places' widgets", () => {
    expect(statusText([LOW, QUIET, MID, EFFORT], ["taskflow/mid"], [], true)).toBe("\u001b[32mlow\u001b[0m");
  });

  it("follows the saved order", () => {
    expect(statusText([LOW, MID], [], ["taskflow/mid"], true)).toBe("\u001b[1;33mmid\u001b[0m\u001b[2m · \u001b[0m\u001b[32mlow\u001b[0m");
    expect(statusText([LOW, MID], [], ["taskflow/mid"], false)).toBe("\u001b[1;33mmid\u001b[0m \u001b[32mlow\u001b[0m");
  });

  it("is unchanged by a spacer ref in the saved order", () => {
    expect(statusText([LOW, MID], [], [STATUSBAR_SPACER, "taskflow/mid"], true)).toBe("\u001b[1;33mmid\u001b[0m\u001b[2m · \u001b[0m\u001b[32mlow\u001b[0m");
  });

  it("is undefined when there is nothing to show, with the separator on or off", () => {
    expect(statusText([EFFORT, QUIET], [], [], true)).toBeUndefined();
    expect(statusText([LOW], ["taskflow/low"], [], true)).toBeUndefined();
    expect(statusText([LOW], ["taskflow/low"], [], false)).toBeUndefined();
  });
});

describe("statusSplit", () => {
  it("is undefined when the statusbar spacer is off", () => {
    expect(statusSplit([LOW, MID], [], [STATUSBAR_SPACER], [], true)).toBeUndefined();
    expect(statusSplit([LOW, MID], [], [STATUSBAR_SPACER], ["toolbar"], true)).toBeUndefined();
  });

  it("is undefined when no shown widget with parts sits after the spacer", () => {
    expect(statusSplit([LOW, MID], [], [], ["statusbar"], true)).toBeUndefined();
    expect(statusSplit([LOW, MID, QUIET], ["taskflow/mid"], ["taskflow/low", STATUSBAR_SPACER, "taskflow/mid", "taskflow/quiet"], ["statusbar"], true)).toBeUndefined();
  });

  it("ignores toolbar widgets after the spacer and splits on the statusbar ones", () => {
    expect(statusSplit([LOW, EFFORT], [], [STATUSBAR_SPACER, "taskflow/low"], ["statusbar"], true)).toEqual({ left: [], right: [{ text: "low", style: { color: "green" } }] });
  });

  it("splits the shown statustexts at the spacer, one dim ` · ` entry between two widgets on a side", () => {
    expect(statusSplit([LOW, MID, PLAIN, QUIET], [], ["taskflow/low", "taskflow/mid", STATUSBAR_SPACER, "taskflow/quiet", "taskflow/plain"], ["statusbar"], true)).toEqual({
      left: [
        { text: "low", style: { color: "green" } },
        { text: " · ", style: { dimColor: true } },
        { text: "mid", style: { color: "yellow", bold: true } },
      ],
      right: [
        { text: "x ", style: {} },
        { text: "y", style: { dimColor: true } },
      ],
    });
  });

  it("puts one plain space entry between two widgets on a side when the separator is off, none next to the spacer", () => {
    expect(statusSplit([LOW, MID, PLAIN, QUIET], [], ["taskflow/low", "taskflow/mid", STATUSBAR_SPACER, "taskflow/quiet", "taskflow/plain"], ["statusbar"], false)).toEqual({
      left: [
        { text: "low", style: { color: "green" } },
        { text: " ", style: {} },
        { text: "mid", style: { color: "yellow", bold: true } },
      ],
      right: [
        { text: "x ", style: {} },
        { text: "y", style: { dimColor: true } },
      ],
    });
  });

  it("leaves the left side empty when the spacer is first, and skips hidden widgets and other places", () => {
    expect(statusSplit([LOW, MID, PLAIN, EFFORT], ["taskflow/plain"], [STATUSBAR_SPACER], ["statusbar"], true)).toEqual({
      left: [],
      right: [
        { text: "low", style: { color: "green" } },
        { text: " · ", style: { dimColor: true } },
        { text: "mid", style: { color: "yellow", bold: true } },
      ],
    });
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
