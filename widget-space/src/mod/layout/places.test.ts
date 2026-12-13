import { describe, expect, it } from "vitest";
import { CATEGORIES, isCategory } from "./places.ts";

describe("CATEGORIES", () => {
  it("are the three places in tab order", () => {
    expect(CATEGORIES).toEqual(["AbovePrompt", "Statusbar", "PromptHint"]);
  });
});

describe("isCategory", () => {
  const rows: Array<[unknown, boolean]> = [
    ["AbovePrompt", true],
    ["Statusbar", true],
    ["PromptHint", true],
    ["statusbar", false],
    ["StatusLine", false],
    ["", false],
    [undefined, false],
    [1, false],
  ];

  it.each(rows)("isCategory(%j) is %s", (v, want) => {
    expect(isCategory(v)).toBe(want);
  });
});
