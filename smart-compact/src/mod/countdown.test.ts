import { describe, expect, test } from "vitest";
import { hintTail } from "./countdown.ts";

const MIN = 60_000;
const hour = (left: number) => ({ expiresAt: left * MIN, compacted: false });

describe("hintTail", () => {
  test("an unknown or 0 fill without a cache reads context 0%", () => {
    expect(hintTail(undefined, undefined, 0)).toBe("context 0%");
    expect(hintTail(Number.NaN, undefined, 0)).toBe("context 0%");
    expect(hintTail(Number.POSITIVE_INFINITY, undefined, 0)).toBe("context 0%");
    expect(hintTail(0, undefined, 0)).toBe("context 0%");
    expect(hintTail(0.4, undefined, 0)).toBe("context 0%");
    expect(hintTail(0.5, undefined, 0)).toBe("context 1%");
  });

  test("an unknown fill with a cache keeps the context part at 0%", () => {
    expect(hintTail(undefined, hour(60), 0)).toBe("context 0% · cache 60m");
    expect(hintTail(Number.POSITIVE_INFINITY, hour(60), 0)).toBe("context 0% · cache 60m");
    expect(hintTail(0.4, hour(60), 0)).toBe("context 0% · cache 60m");
    expect(hintTail(undefined, { expiresAt: 0, compacted: true }, 0)).toBe("context 0% · compacted");
  });

  test("without a 1-hour cache the tail is the context part alone", () => {
    expect(hintTail(25, undefined, 0)).toBe("context 25%");
  });

  test("a 1-hour cache adds its whole minutes left", () => {
    expect(hintTail(25, hour(60), 0)).toBe("context 25% · cache 60m");
  });

  test("the fill is rounded to a whole percent", () => {
    expect(hintTail(42.4, undefined, 0)).toBe("context 42%");
    expect(hintTail(42.5, undefined, 0)).toBe("context 43%");
  });

  test("minutes are floored: 1 ms, half a minute and under a minute left read 0m, a full minute reads 1m", () => {
    expect(hintTail(25, hour(1), 0)).toBe("context 25% · cache 1m");
    expect(hintTail(25, hour(0.5), 0)).toBe("context 25% · cache 0m");
    expect(hintTail(25, { expiresAt: 1, compacted: false }, 0)).toBe("context 25% · cache 0m");
  });

  test("a lapsed cache reads cache cold: exactly at expiry and past it", () => {
    expect(hintTail(25, { expiresAt: 1000, compacted: false }, 1000)).toBe("context 25% · cache cold");
    expect(hintTail(25, hour(0), 0)).toBe("context 25% · cache cold");
    expect(hintTail(25, hour(-3), 0)).toBe("context 25% · cache cold");
    expect(hintTail(25, { expiresAt: 10 * MIN, compacted: false }, 13 * MIN)).toBe("context 25% · cache cold");
  });

  test("after the cold-cache compaction the cache part reads compacted, also when the cache lapsed", () => {
    expect(hintTail(25, { ...hour(5), compacted: true }, 0)).toBe("context 25% · compacted");
    expect(hintTail(25, { ...hour(0), compacted: true }, 0)).toBe("context 25% · compacted");
  });
});
