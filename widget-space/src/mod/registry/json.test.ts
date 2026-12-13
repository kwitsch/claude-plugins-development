import { describe, expect, it } from "vitest";
import { isObject, isPlainObject } from "./json.js";

class Box {
  value = 1;
}

describe("isObject", () => {
  const rows: Array<[string, unknown, boolean]> = [
    ["an object", { a: 1 }, true],
    ["an array", [1], false],
    ["null", null, false],
    ["a string", "x", false],
  ];

  it.each(rows)("%s", (_name, value, want) => {
    expect(isObject(value)).toBe(want);
  });
});

describe("isPlainObject", () => {
  const rows: Array<[string, unknown, boolean]> = [
    ["an object literal", { a: 1 }, true],
    ["an object without prototype", Object.create(null), true],
    ["a class instance", new Box(), false],
    ["an array", [], false],
  ];

  it.each(rows)("%s", (_name, value, want) => {
    expect(isPlainObject(value)).toBe(want);
  });
});
