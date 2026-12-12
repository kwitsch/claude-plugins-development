import { describe, expect, test } from "vitest";
import { COMPACTED_TEXT, countdownView, hintTail } from "./countdown.ts";

const MIN = 60_000;
const hour = (left: number) => ({ expiresAt: left * MIN, compacted: false });

describe("countdownView", () => {
  test("nothing before the first response", () => {
    expect(countdownView(undefined, 0)).toBeUndefined();
  });

  test("a 1-hour cache keeps the normal colour until 10 minutes before the compaction (20 minutes left)", () => {
    expect(countdownView(hour(60), 0)).toEqual({ text: "cache 60m", color: undefined });
    expect(countdownView(hour(20), 0)).toEqual({ text: "cache 20m", color: undefined });
  });

  test("it turns yellow, then red as the compaction nears (10 minutes left)", () => {
    expect(countdownView(hour(19.5), 0)?.color).toBe("rgb(255, 206, 12)");
    expect(countdownView(hour(15), 0)).toEqual({ text: "cache 15m", color: "rgb(255, 137, 29)" });
    expect(countdownView(hour(10), 0)).toEqual({ text: "cache 10m", color: "rgb(255, 59, 48)" });
  });

  test("under a minute left reads <1m", () => {
    expect(countdownView(hour(0.5), 0)?.text).toBe("cache <1m");
  });

  test("a lapsed cache reads cold in red", () => {
    expect(countdownView(hour(0), 0)).toEqual({ text: "cache cold", color: "rgb(255, 59, 48)" });
    expect(countdownView(hour(-3), 0)?.text).toBe("cache cold");
  });

  test("after the compaction the hint replaces the time", () => {
    expect(COMPACTED_TEXT).toBe("cache compacted");
    expect(countdownView({ ...hour(5), compacted: true }, 0)).toEqual({ text: "cache compacted", color: undefined });
  });
});

describe("hintTail", () => {
  test("no known fill means no tail, even with a 1-hour cache", () => {
    expect(hintTail(undefined, hour(60), 0)).toBeUndefined();
    expect(hintTail(Number.NaN, undefined, 0)).toBeUndefined();
    expect(hintTail(Number.POSITIVE_INFINITY, hour(60), 0)).toBeUndefined();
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
