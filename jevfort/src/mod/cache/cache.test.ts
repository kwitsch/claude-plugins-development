import { expect, test } from "vitest";
import { cacheLabel } from "./cache.ts";

test("the band words: 1 minute left reads <1m, 2 read 1m, 59 read 58m, none is cold", async () => {
  expect(cacheLabel(1)).toBe("cache <1m");
  expect(cacheLabel(2)).toBe("cache 1m");
  expect(cacheLabel(59)).toBe("cache 58m");
  expect(cacheLabel(0)).toBe("cache cold");
});
