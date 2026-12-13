import { describe, expect, it } from "vitest";
import { clean, messageOf } from "./text.js";

describe("clean", () => {
  const rows: Array<[string, string, number, string]> = [
    ["a line break becomes one space", "a\nb", 10, "a b"],
    ["CRLF is one line break", "a\r\nb", 10, "a b"],
    ["a lone CR becomes one space", "a\rb", 10, "a b"],
    ["tab and BEL (C0) become spaces", "a\tb\u0007c", 10, "a b c"],
    ["DEL becomes a space", "a\u007Fb", 10, "a b"],
    ["NEL (C1) becomes a space", "a\u0085b", 10, "a b"],
    ["LINE SEPARATOR becomes a space", "a b", 10, "a b"],
    ["PARAGRAPH SEPARATOR becomes a space", "a b", 10, "a b"],
    ["max code points: unchanged", "abcde", 5, "abcde"],
    ["max+1 code points: cut to max, no ellipsis", "abcdef", 5, "abcde"],
    ["counts code points, not UTF-16 units", "abc😀", 4, "abc😀"],
    ["never splits a surrogate pair at the cut", "abc😀x", 3, "abc"],
    ["keeps a pair whole that fits", "abcd😀x", 5, "abcd😀"],
    ["drops a lone high surrogate", "a\uD83Db", 10, "ab"],
    ["drops a lone low surrogate", "a\uDE00b", 10, "ab"],
    ["a dropped lone surrogate does not use the budget", "a\uD83Dbc", 3, "abc"],
    ["spaces stay as given", "low  medium", 20, "low  medium"],
  ];

  it.each(rows)("%s", (_name, text, max, want) => {
    expect(clean(text, max)).toBe(want);
  });
});

describe("messageOf", () => {
  it("reads an Error's message and stringifies anything else", () => {
    expect(messageOf(new Error("boom"))).toBe("boom");
    expect(messageOf("plain")).toBe("plain");
  });
});
