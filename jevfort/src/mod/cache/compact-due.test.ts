import { expect, test } from "vitest";
import { CACHE_COMPACT_WINDOW_MS, compactDue } from "./compact-due.ts";

test("CACHE_COMPACT_WINDOW_MS is 10 minutes", async () => {
  expect(CACHE_COMPACT_WINDOW_MS).toBe(600_000);
});

test("compactDue on the 1-hour lifetime: due from 10 minutes left (edge inclusive), not one millisecond earlier, and when cold", async () => {
  const expires = 1_000_000_000;

  expect(compactDue(expires, expires - CACHE_COMPACT_WINDOW_MS - 1, "1h")).toBe(false);
  expect(compactDue(expires, expires - CACHE_COMPACT_WINDOW_MS, "1h")).toBe(true);
  expect(compactDue(expires, expires - 1, "1h")).toBe(true);
  expect(compactDue(expires, expires, "1h")).toBe(true);
  expect(compactDue(expires, expires + 60_000, "1h")).toBe(true);
});

test("compactDue on the 5-minute lifetime has no window: due only once cold", async () => {
  const expires = 1_000_000_000;

  expect(compactDue(expires, expires - CACHE_COMPACT_WINDOW_MS, "5m")).toBe(false);
  expect(compactDue(expires, expires - 1, "5m")).toBe(false);
  expect(compactDue(expires, expires, "5m")).toBe(true);
  expect(compactDue(expires, expires + 1, "5m")).toBe(true);
});

test("compactDue is never due before a response was seen (expires 0) or after a standing compaction cleared it", async () => {
  expect(compactDue(0, 0, "1h")).toBe(false);
  expect(compactDue(0, 5_000_000, "1h")).toBe(false);
  expect(compactDue(0, 5_000_000, "5m")).toBe(false);
  expect(compactDue(-1, 5_000_000, "1h")).toBe(false);
});
