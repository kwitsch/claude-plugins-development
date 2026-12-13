import { describe, expect, it } from "vitest";
import { cut, isRecord, mdEscape, messageOf, printable } from "./text.ts";

describe("cut", () => {
  it("keeps a text of exactly max code points", () => {
    expect(cut("abc", 3)).toBe("abc");
  });

  it("cuts a longer text to max code points and appends an ellipsis", () => {
    expect(cut("abcd", 3)).toBe("abc…");
  });

  it("counts code points, not UTF-16 units", () => {
    expect(cut("😀😀", 2)).toBe("😀😀");
    expect(cut("😀😀😀", 2)).toBe("😀😀…");
  });
});

describe("printable", () => {
  it("drops C0, C1 and DEL control characters", () => {
    expect(printable("a\u0007b\u009bc\u007fd", false)).toBe("abcd");
  });

  it("keeps newline and tab only with keepLines", () => {
    expect(printable("a\nb\tc", true)).toBe("a\nb\tc");
    expect(printable("a\nb\tc", false)).toBe("abc");
  });
});

describe("mdEscape", () => {
  it("backslash-escapes markdown and table syntax", () => {
    expect(mdEscape("a[b](c)*_`<>#|\\")).toBe("a\\[b\\]\\(c\\)\\*\\_\\`\\<\\>\\#\\|\\\\");
  });

  it("leaves plain text alone", () => {
    expect(mdEscape("o/r fix-crash 1.2")).toBe("o/r fix-crash 1.2");
  });
});

describe("isRecord", () => {
  it.each([
    [{}, true],
    [{ a: 1 }, true],
    [[], false],
    [null, false],
    ["x", false],
    [undefined, false],
  ])("%j -> %s", (v, want) => {
    expect(isRecord(v)).toBe(want);
  });
});

describe("messageOf", () => {
  it("reads an Error's message or the string form", () => {
    expect(messageOf(new Error("boom"))).toBe("boom");
    expect(messageOf(3)).toBe("3");
  });
});

describe("cut at a surrogate pair", () => {
  it("drops a lone surrogate left at the cut (a split pair must not reach the API)", () => {
    expect(cut("ab\uD800c", 3)).toBe("ab…");
    expect(cut("a😀b", 2)).toBe("a😀…");
  });
});
