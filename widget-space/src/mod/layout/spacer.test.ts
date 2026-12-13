import { describe, expect, it } from "vitest";
import { refOf } from "../registry/registry.js";
import type { Widget } from "../registry/registry.js";
import { flipSpacer, readSpacers, SPACER_PLACES, spacerPlace, withSpacers } from "./spacer.js";

const EFFORT: Widget = { plugin: "jevfort", id: "effort", title: "Effort band", category: "toolbar", kind: "statustext", parts: [] };

describe("SPACER_PLACES", () => {
  it("are the toolbar and the statusbar, in tab order", () => {
    expect(SPACER_PLACES).toEqual(["toolbar", "statusbar"]);
  });
});

describe("withSpacers", () => {
  it("appends exactly the two spacers after the registry", () => {
    const list = withSpacers([EFFORT]);

    expect(list.map((w) => refOf(w))).toEqual(["jevfort/effort", "widget-space/toolbar-spacer", "widget-space/statusbar-spacer"]);

    expect(list.slice(1)).toEqual([
      { plugin: "widget-space", id: "toolbar-spacer", title: "Spacer", category: "toolbar", kind: "spacer" },
      { plugin: "widget-space", id: "statusbar-spacer", title: "Spacer", category: "statusbar", kind: "spacer" },
    ]);
  });

  it("gives the two spacers for an empty registry", () => {
    expect(withSpacers([]).map((w) => refOf(w))).toEqual(["widget-space/toolbar-spacer", "widget-space/statusbar-spacer"]);
  });

  it("leaves the registry unchanged", () => {
    const registry: Array<Widget> = [EFFORT];

    withSpacers(registry);

    expect(registry).toEqual([EFFORT]);
  });
});

describe("readSpacers", () => {
  const rows: Array<[string, unknown, Array<string>]> = [
    ["a missing value as off", undefined, []],
    ["a string as off", "toolbar", []],
    ["an object as off", { toolbar: true }, []],
    ["an array with an unknown entry as off", ["toolbar", "infobar"], []],
    ["an array with a capitalized place as off", ["Toolbar"], []],
    ["an empty array as off", [], []],
    ["duplicates in any order into tab order", ["statusbar", "toolbar", "toolbar"], ["toolbar", "statusbar"]],
    ["the statusbar alone", ["statusbar"], ["statusbar"]],
    ["the toolbar alone", ["toolbar"], ["toolbar"]],
  ];

  it.each(rows)("reads %s", (_name, value, want) => {
    expect(readSpacers(value)).toEqual(want);
  });
});

describe("flipSpacer", () => {
  it("switches a place on, in tab order", () => {
    expect(flipSpacer(["statusbar"], "toolbar")).toEqual(["toolbar", "statusbar"]);
  });

  it("switches a place off", () => {
    expect(flipSpacer(["toolbar", "statusbar"], "statusbar")).toEqual(["toolbar"]);
  });

  it("switches the last one off, leaving none", () => {
    expect(flipSpacer(["toolbar"], "toolbar")).toEqual([]);
  });

  it("switches on from none", () => {
    expect(flipSpacer([], "statusbar")).toEqual(["statusbar"]);
  });

  it("leaves its input unchanged", () => {
    const on: Array<"toolbar" | "statusbar"> = ["toolbar"];

    flipSpacer(on, "toolbar");

    expect(on).toEqual(["toolbar"]);
  });
});

describe("spacerPlace", () => {
  const rows: Array<[string, string | undefined]> = [
    ["widget-space/toolbar-spacer", "toolbar"],
    ["widget-space/statusbar-spacer", "statusbar"],
    ["widget-space/infobar-spacer", undefined],
    ["widget-space/spacer", undefined],
    ["decide/toolbar-spacer", undefined],
    ["toolbar-spacer", undefined],
    ["", undefined],
  ];

  it.each(rows)("spacerPlace(%j) is %j", (ref, want) => {
    expect(spacerPlace(ref)).toBe(want);
  });
});
