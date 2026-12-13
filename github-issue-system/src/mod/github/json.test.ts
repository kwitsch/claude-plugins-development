import { describe, expect, it } from "vitest";
import { at, nodes, num, readRepo, str } from "./json.ts";

describe("at, str, num, nodes", () => {
  it("at walks records and stops at anything else", () => {
    expect(at({ a: { b: 1 } }, "a", "b")).toBe(1);
    expect(at({ a: [1] }, "a", "0")).toBeUndefined();
    expect(at(null, "a")).toBeUndefined();
  });

  it("str and num keep only their own type", () => {
    expect(str("x")).toBe("x");
    expect(str(1)).toBe("");
    expect(num(2)).toBe(2);
    expect(num("2")).toBeUndefined();
    expect(num(Number.NaN)).toBeUndefined();
  });

  it("nodes reads a GraphQL connection's nodes array", () => {
    expect(nodes({ nodes: [1, 2] })).toEqual([1, 2]);
    expect(nodes({ nodes: "x" })).toEqual([]);
    expect(nodes(undefined)).toEqual([]);
  });
});

describe("readRepo", () => {
  it("reads gh repo view's JSON", () => {
    expect(readRepo({ nameWithOwner: "o/r", url: "https://github.com/o/r", defaultBranchRef: { name: "main" } })).toEqual({ owner: "o", name: "r", nameWithOwner: "o/r", url: "https://github.com/o/r", defaultBranch: "main" });
  });

  it.each([{}, { nameWithOwner: "o", defaultBranchRef: { name: "main" } }, { nameWithOwner: "o/r" }])("refuses %j", (v) => {
    expect(readRepo(v)).toBeUndefined();
  });
});
