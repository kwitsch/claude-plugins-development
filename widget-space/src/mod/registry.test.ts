import { describe, expect, it } from "vitest";
import { MAX_HIDDEN, MAX_PER_PLUGIN, MAX_WIDGETS } from "./counts.ts";
import { readHidden, refOf, toggleHidden, upsert } from "./registry.ts";
import type { Widget } from "./registry.ts";

const button = (plugin: string, id: string, label = "L"): Widget => ({ plugin, id, title: "T", category: "AbovePrompt", kind: "button", label, press: { tool: `mcp__${plugin}__x` } });

const status = (plugin: string, id: string): Widget => ({ plugin, id, title: "T", category: "Statusbar", kind: "statustext", parts: [] });

const info = (plugin: string, id: string): Widget => ({ plugin, id, title: "T", category: "PromptHint", kind: "infotext", text: "i" });

const ofPlugin = (plugin: string, n: number) => Array.from({ length: n }, (_v, i) => button(plugin, `w${i}`));

describe("refOf", () => {
  it("is <plugin>/<id>", () => {
    expect(refOf(button("decide", "headless"))).toBe("decide/headless");
  });
});

describe("upsert", () => {
  it("appends a new widget", () => {
    const list = [button("a", "one")];

    expect(upsert(list, button("b", "two"))).toEqual({ list: [button("a", "one"), button("b", "two")] });
  });

  it("replaces a widget with the same ref in place", () => {
    const list = [button("a", "one"), button("a", "two"), button("b", "three")];

    expect(upsert(list, button("a", "two", "new"))).toEqual({ list: [button("a", "one"), button("a", "two", "new"), button("b", "three")] });
  });

  it("moves a widget re-registered under another place, keeping its slot", () => {
    expect(upsert([button("a", "one"), button("b", "two")], info("a", "one"))).toEqual({ list: [info("a", "one"), button("b", "two")] });
  });

  it(`accepts the ${MAX_PER_PLUGIN}th widget of a plugin and refuses the next`, () => {
    expect(MAX_PER_PLUGIN).toBe(8);
    expect(upsert(ofPlugin("p", 7), button("p", "new"))).toEqual({ list: [...ofPlugin("p", 7), button("p", "new")] });
    expect(upsert(ofPlugin("p", 8), button("p", "new"))).toEqual({ error: "too many widgets" });
  });

  it(`counts a plugin's widgets across all places: the ${MAX_PER_PLUGIN}th is accepted, the next refused`, () => {
    const mixed = [...ofPlugin("p", 3), status("p", "s0"), status("p", "s1"), status("p", "s2"), info("p", "i0"), info("p", "i1")];

    expect(upsert(mixed.slice(0, 7), info("p", "new"))).toEqual({ list: [...mixed.slice(0, 7), info("p", "new")] });
    expect(upsert(mixed, info("p", "new"))).toEqual({ error: "too many widgets" });
  });

  it("still updates a widget of a plugin at its cap", () => {
    expect(upsert(ofPlugin("p", 8), button("p", "w0", "new"))).toEqual({ list: [button("p", "w0", "new"), ...ofPlugin("p", 8).slice(1)] });
  });

  it(`accepts the ${MAX_WIDGETS}th widget in all and refuses the next`, () => {
    expect(MAX_WIDGETS).toBe(32);

    const full = [...ofPlugin("a", 8), ...ofPlugin("b", 8), ...ofPlugin("c", 8), ...ofPlugin("d", 8)];

    expect(upsert(full.slice(0, 31), button("e", "new"))).toEqual({ list: [...full.slice(0, 31), button("e", "new")] });
    expect(upsert(full, button("e", "new"))).toEqual({ error: "too many widgets" });
  });
});

describe("toggleHidden", () => {
  it("adds a ref that is not hidden and removes one that is", () => {
    expect(toggleHidden(["a/x"], "b/y")).toEqual(["a/x", "b/y"]);
    expect(toggleHidden(["a/x", "b/y"], "a/x")).toEqual(["b/y"]);
  });

  it(`keeps the newest ${MAX_HIDDEN} refs`, () => {
    expect(MAX_HIDDEN).toBe(256);

    const full = Array.from({ length: 256 }, (_v, i) => `p/w${i}`);

    expect(toggleHidden(full.slice(0, 255), "q/new")).toHaveLength(256);

    const cut = toggleHidden(full, "q/new");

    expect(cut).toHaveLength(256);
    expect(cut[0]).toBe("p/w1");
    expect(cut.at(-1)).toBe("q/new");
  });
});

describe("readHidden", () => {
  it("keeps an array of strings, cut to the newest MAX_HIDDEN", () => {
    const many = Array.from({ length: 300 }, (_v, i) => `p/w${i}`);

    expect(readHidden(["a/x"])).toEqual(["a/x"]);
    expect(readHidden(many)).toEqual(many.slice(-256));
  });

  const bad: Array<[string, unknown]> = [
    ["undefined", undefined],
    ["a string", "a/x"],
    ["an array with a number", ["a/x", 1]],
    ["an object", { a: "x" }],
  ];

  it.each(bad)("reads %s as nothing hidden", (_name, value) => {
    expect(readHidden(value)).toEqual([]);
  });
});
