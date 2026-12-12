import { describe, expect, test } from "vitest";
import { COMPACTED_TEXT, countdownView } from "./countdown.ts";

const MIN = 60_000;
const hour = (left: number) => ({ expiresAt: left * MIN, ttl: "1h" as const, compacted: false });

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

  test("a 5-minute cache has its compaction when it is cold, so it is orange to red from the start", () => {
    expect(countdownView({ expiresAt: 5 * MIN, ttl: "5m", compacted: false }, 0)).toEqual({ text: "cache 5m", color: "rgb(255, 137, 29)" });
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
