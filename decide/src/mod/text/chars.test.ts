import { describe, expect, it } from "vitest";
import { cut, utf8Bytes } from "./chars.ts";

describe("cut", () => {
  const rows: Array<[string, string, number, string]> = [
    ["max-1 code points → unchanged", "abcd", 5, "abcd"],
    ["max code points → unchanged", "abcde", 5, "abcde"],
    ["max+1 code points → cut with …", "abcdef", 5, "abcde…"],
    ["counts code points, not UTF-16 units", "abc😀", 4, "abc😀"],
    ["keeps a surrogate pair whole at the cut", "abcd😀x", 5, "abcd😀…"],
    ["drops a lone surrogate at the cut", "abcd\uD83Dxy", 5, "abcd…"],
  ];

  it.each(rows)("%s", (_name, text, max, want) => {
    expect(cut(text, max)).toBe(want);
  });
});

describe("utf8Bytes", () => {
  const rows: Array<[string, number]> = [
    ["", 0],
    ["a\u007F", 2],
    ["\u0080߿", 4],
    ["ࠀ�", 6],
    ["\u{10000}\u{10FFFF}", 8],
    ["\uD800", 3],
  ];

  it.each(rows)("%j → %i", (text, want) => {
    expect(utf8Bytes(text)).toBe(want);
    expect(utf8Bytes(text)).toBe(new TextEncoder().encode(text).length);
  });
});
