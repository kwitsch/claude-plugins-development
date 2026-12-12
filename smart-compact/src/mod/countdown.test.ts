import { describe, expect, test } from "vitest";
import { hintTail } from "./countdown.ts";

const MIN = 60_000;
const hour = (left: number) => ({ expiresAt: left * MIN, compacted: false });

describe("hintTail", () => {
  test("no known fill and no cache means no tail; with a 1-hour cache the cache part stands alone", () => {
    expect(hintTail(undefined, undefined, 0)).toBeUndefined();
    expect(hintTail(Number.NaN, undefined, 0)).toBeUndefined();
    expect(hintTail(undefined, hour(60), 0)).toBe("cache 60m");
    expect(hintTail(Number.POSITIVE_INFINITY, hour(60), 0)).toBe("cache 60m");
    expect(hintTail(undefined, { expiresAt: 0, compacted: true }, 0)).toBe("compacted");
  });

  test("a missing or 0 fill leaves the context part out", () => {
    expect(hintTail(0, undefined, 0)).toBeUndefined();
    expect(hintTail(0.4, undefined, 0)).toBeUndefined();
    expect(hintTail(0, hour(60), 0)).toBe("cache 60m");
    expect(hintTail(0.4, hour(60), 0)).toBe("cache 60m");
    expect(hintTail(0.5, undefined, 0)).toBe("context 1%");
  });

  test("without a 1-hour cache the tail is the context part alone", () => {
    expect(hintTail(25, undefined, 0)).toBe("context 25%");
  });

  test("a 1-hour cache adds its whole minutes left", () => {
    expect(hintTail(25, hour(60), 0)).toBe("context 25% • cache 60m");
  });

  test("the fill is rounded to a whole percent", () => {
    expect(hintTail(42.4, undefined, 0)).toBe("context 42%");
    expect(hintTail(42.5, undefined, 0)).toBe("context 43%");
  });

  test("minutes are floored and clamped at 0: under a minute and lapsed both read 0m", () => {
    expect(hintTail(25, hour(1), 0)).toBe("context 25% • cache 1m");
    expect(hintTail(25, hour(0.5), 0)).toBe("context 25% • cache 0m");
    expect(hintTail(25, hour(0), 0)).toBe("context 25% • cache 0m");
    expect(hintTail(25, hour(-3), 0)).toBe("context 25% • cache 0m");
  });

  test("after the cold-cache compaction the cache part reads compacted", () => {
    expect(hintTail(25, { ...hour(5), compacted: true }, 0)).toBe("context 25% • compacted");
  });
});
