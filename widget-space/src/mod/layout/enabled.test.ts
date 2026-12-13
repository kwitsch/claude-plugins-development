import { describe, expect, it } from "vitest";
import { enableKey, flipEnabled, readEnabled } from "./enabled.js";

describe("enableKey", () => {
  it("is a pinned literal", () => {
    expect(enableKey("statusbar")).toBe("c:statusbar");
    expect(enableKey("toolbar")).toBe("c:toolbar");
  });
});

describe("readEnabled", () => {
  const rows: Array<[string, unknown, Array<string>]> = [
    ["a missing value as the default", undefined, ["toolbar", "infobar"]],
    ["a string as the default", "x", ["toolbar", "infobar"]],
    ["an object as the default", { toolbar: true }, ["toolbar", "infobar"]],
    ["an array with an unknown entry as the default", ["toolbar", "nope"], ["toolbar", "infobar"]],
    ["an array with a capitalized label as the default", ["Toolbar"], ["toolbar", "infobar"]],
    ["an empty array as all off", [], []],
    ["duplicates in any order into tab order", ["infobar", "toolbar", "infobar"], ["toolbar", "infobar"]],
    ["the statusbar alone", ["statusbar"], ["statusbar"]],
    ["all three", ["statusbar", "infobar", "toolbar"], ["toolbar", "statusbar", "infobar"]],
  ];

  it.each(rows)("reads %s", (_name, value, want) => {
    expect(readEnabled(value)).toEqual(want);
  });

  it("returns a fresh default each time", () => {
    const first = readEnabled(undefined);

    first.push("statusbar");

    expect(readEnabled(undefined)).toEqual(["toolbar", "infobar"]);
  });
});

describe("flipEnabled", () => {
  it("adds a place in tab order", () => {
    expect(flipEnabled(["toolbar", "infobar"], "statusbar")).toEqual(["toolbar", "statusbar", "infobar"]);
  });

  it("removes a place", () => {
    expect(flipEnabled(["toolbar", "infobar"], "toolbar")).toEqual(["infobar"]);
  });

  it("removes the last place, leaving all off", () => {
    expect(flipEnabled(["infobar"], "infobar")).toEqual([]);
  });

  it("adds to all off", () => {
    expect(flipEnabled([], "toolbar")).toEqual(["toolbar"]);
  });

  it("leaves its input unchanged", () => {
    const enabled: Array<"toolbar" | "statusbar" | "infobar"> = ["toolbar", "infobar"];

    flipEnabled(enabled, "toolbar");

    expect(enabled).toEqual(["toolbar", "infobar"]);
  });
});
