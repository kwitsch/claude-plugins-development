// Pure functions of src/hooks/ and the copies the mod tests in claude-tests/ must keep in step with the source (those
// tests run on the built plugin under `claude plugin test` and cannot import src/).
import { expect, test } from "vitest";
import { REQUEST_TOOL, TOOL_PREFIX } from "../claude-tests/world.js";
import { JEV_REQUEST, JEV_TOOL_PREFIX } from "../src/hooks/jev.ts";

/** claude-tests/world.ts copies the request tool's name: it must equal the source's. */
test("the jev-api tool prefix of the mod tests equals JEV_TOOL_PREFIX of src/hooks/jev.ts", () => {
  expect(TOOL_PREFIX).toBe(JEV_TOOL_PREFIX);
});

test("the request tool name of the mod tests equals JEV_REQUEST of src/hooks/jev.ts", () => {
  expect(REQUEST_TOOL).toBe(JEV_REQUEST);
});

test("the band words: 1 minute left reads <1m, 2 read 1m, 59 read 58m, none is cold", async () => {
  const { cacheLabel } = await import("../src/hooks/cache.ts");

  expect(cacheLabel(1)).toBe("cache <1m");
  expect(cacheLabel(2)).toBe("cache 1m");
  expect(cacheLabel(59)).toBe("cache 58m");
  expect(cacheLabel(0)).toBe("cache cold");
});

// the per-test timeout is the bound: a quadratic scan would not finish in it
test("mentionedPaths scans a 400 KB text full of quotes and paths in bounded time", { timeout: 2000 }, async () => {
  const { mentionedPaths } = await import("../src/hooks/candidates.ts");

  expect(mentionedPaths(["\"abc\" a/b.ts ".repeat(30_000)])).toEqual(["a/b.ts"]);
});

test("pickCandidate takes at exactly the threshold, not below it, and not without a probability", async () => {
  const { pickCandidate } = await import("../src/hooks/policy.ts");

  const cands = [{ key: "read a", label: "a" }] as never;
  const ans = (probabilities: Record<string, number>) => ({ type: "choice", choice: "read a", probabilities, confidence: 0.9 }) as never;

  expect(pickCandidate(ans({ "read a": 0.85 }), cands, 0.85)).toBeDefined();
  expect(pickCandidate(ans({ "read a": 0.84 }), cands, 0.85)).toBeUndefined();
  expect(pickCandidate(ans({}), cands, 0.85)).toBeUndefined();
  expect(pickCandidate(ans({}), cands, 0)).toBeDefined();
});

test("compactInstructions keeps at 2.2 and drops below 0.8, with an unanswered item neither", async () => {
  const { compactInstructions } = await import("../src/hooks/compact.ts");

  const items = ["a", "b", "c", "d", "e", "f"].map((label) => ({ id: label, label, result: "" })) as never;
  const text = compactInstructions(items, [2.2, 2.19, 0.8, 0.79, undefined, 0]) as string;

  expect(text).toContain("from: a.");
  expect(text).toContain("dropped: d; f.");
  expect(compactInstructions(items, [2.19, 0.8, undefined, 1, 1.5, 2])).toBeUndefined();
});

test("SWITCH_AT is 0.85", async () => {
  const { SWITCH_AT } = await import("../src/hooks/agents.ts");

  expect(SWITCH_AT).toBe(0.85);
});
