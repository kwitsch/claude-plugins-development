import { expect, test } from "vitest";
import { REQUEST_TOOL, TOOL_PREFIX } from "../../claude-tests/world.js";
import { pickCandidate } from "./actions.ts";
import { SWITCH_AT } from "./agents.ts";
import { cacheLabel } from "./cache.ts";
import type { Candidate } from "./candidates.ts";
import { CACHE_COMPACT_WINDOW_MS, compactDue } from "./compact-due.ts";
import { compactInstructions } from "./compact.ts";
import type { Item } from "./compact.ts";
import { JEV_REQUEST, JEV_TOOL_PREFIX } from "./jev/tools.ts";
import type { ChoiceAnswer } from "./jev/types.ts";
import { mentionedPaths } from "./mentions.ts";

test("the jev-api tool prefix of the mod tests equals JEV_TOOL_PREFIX of src/hooks/jev/tools.ts", () => {
  expect(TOOL_PREFIX).toBe(JEV_TOOL_PREFIX);
});

test("the request tool name of the mod tests equals JEV_REQUEST of src/hooks/jev/tools.ts", () => {
  expect(REQUEST_TOOL).toBe(JEV_REQUEST);
});

test("the band words: 1 minute left reads <1m, 2 read 1m, 59 read 58m, none is cold", async () => {
  expect(cacheLabel(1)).toBe("cache <1m");
  expect(cacheLabel(2)).toBe("cache 1m");
  expect(cacheLabel(59)).toBe("cache 58m");
  expect(cacheLabel(0)).toBe("cache cold");
});

test("mentionedPaths scans a 400 KB text full of quotes and paths in bounded time", async () => {
  expect(mentionedPaths(["\"abc\" a/b.ts ".repeat(30_000)])).toEqual(["a/b.ts"]);
});

const ans = (probabilities: Record<string, number>): ChoiceAnswer => ({ type: "choice", choice: "read a", probabilities, confidence: 0.9 });

test("pickCandidate takes at exactly the threshold, not below it, and not without a probability", async () => {
  const cands: Array<Candidate> = [{ key: "read a", description: "a", tool: "Read", input: {} }];

  expect(pickCandidate(ans({ "read a": 0.85 }), cands, 0.85)).toBeDefined();
  expect(pickCandidate(ans({ "read a": 0.84 }), cands, 0.85)).toBeUndefined();
  expect(pickCandidate(ans({}), cands, 0.85)).toBeUndefined();
  expect(pickCandidate(ans({}), cands, 0)).toBeDefined();
});

test("compactInstructions keeps at 2.2 and drops below 0.8, with an unanswered item neither", async () => {
  const items: Array<Item> = ["a", "b", "c", "d", "e", "f"].map((label) => ({ id: label, label, result: "" }));
  const text = compactInstructions(items, [2.2, 2.19, 0.8, 0.79, undefined, 0]) ?? "";

  expect(text).toContain("from: a.");
  expect(text).toContain("dropped: d; f.");
  expect(compactInstructions(items, [2.19, 0.8, undefined, 1, 1.5, 2])).toBeUndefined();
});

test("SWITCH_AT is 0.85", async () => {
  expect(SWITCH_AT).toBe(0.85);
});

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
