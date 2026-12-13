import { describe, expect, test } from "vitest";
import { cacheText } from "./countdown.ts";

const MIN = 60_000;
const hour = (left: number) => ({ expiresAt: left * MIN, compacted: false });

describe("cacheText", () => {
  test("without a 1-hour cache the text is empty", () => {
    expect(cacheText(undefined, 0)).toBe("");
  });

  test("a 1-hour cache reads its whole minutes left", () => {
    expect(cacheText(hour(60), 0)).toBe("cache 60m");
  });

  test("minutes are floored: 1 ms, half a minute and under a minute left read 0m, a full minute reads 1m", () => {
    expect(cacheText(hour(1), 0)).toBe("cache 1m");
    expect(cacheText(hour(0.5), 0)).toBe("cache 0m");
    expect(cacheText({ expiresAt: 1, compacted: false }, 0)).toBe("cache 0m");
  });

  test("a lapsed cache reads cache cold: exactly at expiry and past it", () => {
    expect(cacheText({ expiresAt: 1000, compacted: false }, 1000)).toBe("cache cold");
    expect(cacheText(hour(0), 0)).toBe("cache cold");
    expect(cacheText(hour(-3), 0)).toBe("cache cold");
    expect(cacheText({ expiresAt: 10 * MIN, compacted: false }, 13 * MIN)).toBe("cache cold");
  });

  test("after the cold-cache compaction the text reads compacted, also when the cache lapsed", () => {
    expect(cacheText({ ...hour(5), compacted: true }, 0)).toBe("compacted");
    expect(cacheText({ ...hour(0), compacted: true }, 0)).toBe("compacted");
  });
});
