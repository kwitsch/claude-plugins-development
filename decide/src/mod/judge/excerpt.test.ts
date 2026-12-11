import { describe, expect, it } from "vitest";
import { clipAnswer } from "./excerpt.ts";

describe("clipAnswer", () => {
  it("a paragraph over 800 code points keeps 480 head and 240 tail; a text over 6000 keeps head and tail around an omission line", () => {
    const p = `${"a".repeat(500)}${"b".repeat(400)}`;

    expect(clipAnswer(p)).toBe(`${"a".repeat(480)} [...] ${"b".repeat(240)}`);

    const long = Array.from({ length: 20 }, () => "c".repeat(700)).join("\n\n");
    const clipped = clipAnswer(long);

    expect([...clipped].length < 6100).toBe(true);
    expect(clipped).toContain("characters omitted");
  });
});
