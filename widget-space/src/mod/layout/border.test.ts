import { describe, expect, it } from "vitest";
import { readBorder } from "./border.js";

describe("readBorder", () => {
  const rows: Array<[string, unknown, boolean]> = [
    ["undefined", undefined, true],
    ["true", true, true],
    ["false", false, false],
    ["the string false", "false", true],
    ["zero", 0, true],
    ["null", null, true],
    ["an empty array", [], true],
    ["an empty object", {}, true],
  ];

  it.each(rows)("%s", (_name, value, want) => {
    expect(readBorder(value)).toBe(want);
  });
});
