import { describe, expect, it } from "vitest";
import { MAX_ORDER } from "../registry/counts.js";
import { refOf } from "../registry/registry.js";
import type { Widget } from "../registry/registry.js";
import { CATEGORIES, isCategory, moveRef, readOrder, sortByOrder } from "./places.js";
import { withSpacers } from "./spacer.js";

const above = (id: string): Widget => ({ plugin: "p", id, title: id, category: "toolbar", kind: "statustext", parts: [] });

const status = (id: string): Widget => ({ plugin: "p", id, title: id, category: "statusbar", kind: "statustext", parts: [] });

const R1 = above("r1");

const R2 = above("r2");

const S1 = status("s1");

const S2 = status("s2");

const absent = (n: number) => Array.from({ length: n }, (_v, i) => `gone/w${i}`);

describe("CATEGORIES", () => {
  it("are the three places in tab order", () => {
    expect(CATEGORIES).toEqual(["toolbar", "statusbar", "infobar"]);
  });
});

describe("isCategory", () => {
  const rows: Array<[unknown, boolean]> = [
    ["toolbar", true],
    ["statusbar", true],
    ["infobar", true],
    ["AbovePrompt", false],
    ["Statusbar", false],
    ["PromptHint", false],
    ["Toolbar", false],
    ["StatusLine", false],
    ["", false],
    [undefined, false],
    [1, false],
  ];

  it.each(rows)("isCategory(%j) is %s", (v, want) => {
    expect(isCategory(v)).toBe(want);
  });
});

describe("readOrder", () => {
  it("keeps an array of strings", () => {
    expect(readOrder(["a/x", "b/y"])).toEqual(["a/x", "b/y"]);
  });

  it(`keeps ${MAX_ORDER} refs and cuts ${MAX_ORDER + 1} to the front ${MAX_ORDER}`, () => {
    expect(MAX_ORDER).toBe(256);

    const many = Array.from({ length: 257 }, (_v, i) => `p/w${i}`);

    expect(readOrder(many.slice(0, 256))).toEqual(many.slice(0, 256));
    expect(readOrder(many)).toEqual(many.slice(0, 256));
  });

  const bad: Array<[string, unknown]> = [
    ["undefined", undefined],
    ["a string", "a/x"],
    ["an array with a number", ["a/x", 1]],
    ["an object", { a: "x" }],
  ];

  it.each(bad)("reads %s as no order", (_name, value) => {
    expect(readOrder(value)).toEqual([]);
  });
});

describe("sortByOrder", () => {
  it("puts the ordered refs first by their index, then the rest in registry order", () => {
    expect(sortByOrder([R1, S1, R2, S2], ["p/r2", "gone/x", "p/s1"])).toEqual([R2, S1, R1, S2]);
  });

  it("keeps registry order without a saved order", () => {
    expect(sortByOrder([R1, S1, R2], [])).toEqual([R1, S1, R2]);
  });

  it("leaves its input unchanged", () => {
    const list = [R1, R2];

    sortByOrder(list, ["p/r2"]);

    expect(list).toEqual([R1, R2]);
  });
});

describe("moveRef", () => {
  it("swaps with the nearest widget of the same place, skipping other places", () => {
    expect(moveRef([R1, S1, R2], [], "p/r2", -1)).toEqual(["p/r2", "p/s1", "p/r1"]);
    expect(moveRef([R1, S1, R2], [], "p/r1", 1)).toEqual(["p/r2", "p/s1", "p/r1"]);
  });

  it("moves within the saved order", () => {
    expect(moveRef([R1, R2, S1], ["p/r2", "p/r1"], "p/r1", -1)).toEqual(["p/r1", "p/r2", "p/s1"]);
  });

  const edges: Array<[string, string, -1 | 1]> = [
    ["the first of its place moved up", "p/r1", -1],
    ["the last of its place moved down", "p/r2", 1],
    ["the only one of its place moved up", "p/s1", -1],
    ["the only one of its place moved down", "p/s1", 1],
    ["an absent ref", "q/none", -1],
  ];

  it.each(edges)("returns undefined for %s", (_name, ref, by) => {
    expect(moveRef([R1, S1, R2], [], ref, by)).toBeUndefined();
  });

  it("keeps the refs of absent widgets after the present ones", () => {
    expect(moveRef([R1, R2, S1], ["gone/a", "p/r1", "p/r2"], "p/r2", -1)).toEqual(["p/r2", "p/r1", "p/s1", "gone/a"]);
  });

  it(`keeps ${MAX_ORDER} refs and cuts the result to the front ${MAX_ORDER}`, () => {
    expect(moveRef([R1, R2, S1], absent(253), "p/r2", -1)).toEqual(["p/r2", "p/r1", "p/s1", ...absent(253)]);

    const cut = moveRef([R1, R2, S1], absent(254), "p/r2", -1);

    expect(cut).toHaveLength(256);
    expect(cut?.slice(0, 3)).toEqual(["p/r2", "p/r1", "p/s1"]);
    expect(cut?.at(-1)).toBe("gone/w252");
  });
});

describe("ordering with the spacers", () => {
  it("sorts a spacer whose ref is not in the order last in its place", () => {
    expect(sortByOrder(withSpacers([R1, R2]), ["p/r2", "p/r1"]).map((w) => refOf(w))).toEqual(["p/r2", "p/r1", "widget-space/toolbar-spacer", "widget-space/statusbar-spacer"]);
  });

  it("follows a spacer ref saved in the order", () => {
    expect(sortByOrder(withSpacers([R1, R2]), ["p/r1", "widget-space/toolbar-spacer", "p/r2"]).map((w) => refOf(w))).toEqual(["p/r1", "widget-space/toolbar-spacer", "p/r2", "widget-space/statusbar-spacer"]);
  });

  it("swaps a widget with its place's spacer and back", () => {
    const list = withSpacers([R1, S1]);

    const down = moveRef(list, [], "p/r1", 1);

    expect(down).toEqual(["widget-space/toolbar-spacer", "p/s1", "p/r1", "widget-space/statusbar-spacer"]);

    expect(moveRef(list, down ?? [], "p/r1", -1)).toEqual(["p/r1", "p/s1", "widget-space/toolbar-spacer", "widget-space/statusbar-spacer"]);
  });

  it("moves a spacer up past a widget of its place, skipping other places", () => {
    expect(moveRef(withSpacers([S1, R1]), [], "widget-space/statusbar-spacer", -1)).toEqual(["widget-space/statusbar-spacer", "p/r1", "widget-space/toolbar-spacer", "p/s1"]);
  });

  it("does not move a spacer that is already last of its place", () => {
    expect(moveRef(withSpacers([R1, S1]), [], "widget-space/toolbar-spacer", 1)).toBeUndefined();
  });
});
