// Unit tests of src/hooks/environment.ts: the pure rules behind the get-environment tool.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { advisorConfigured, binaryCandidates, coderabbitAllowanceLeft, coderabbitAuthenticated, COMPACTION_PREFIX, compactionMark, listedTools, pluginEnabled, TOOL_NAMES } from "../src/hooks/environment.ts";
import type { SessionMessage } from "../src/hooks/types.ts";

/** The captured, redacted output of `coderabbit usage --agent`. */
const FIXTURE = readFileSync(new URL("./fixtures/coderabbit-usage.json", import.meta.url), "utf8");

describe("listedTools", () => {
  const none = { jevApi: false, graphmind: false };

  const rows: Array<[string, Array<string>, { jevApi: boolean; graphmind: boolean }]> = [
    ["nothing listed", [], none],
    ["jev-api only", ["mcp__jev-api__request"], { ...none, jevApi: true }],
    ["graphmind only", ["mcp__graphmind__gm_search"], { ...none, graphmind: true }],
    // the advisor in the list proves it is ignored
    ["both among others", ["Read", "mcp__jev-api__request", "advisor", "mcp__graphmind__gm_search", "mcp__other__x"], { jevApi: true, graphmind: true }],
    ["similar names do not count", ["mcp__jev-api__request_x", "advisor2", "mcp__graphmind__gm_fn"], none],
  ];

  for (const [name, names, want] of rows) {
    test(name, () => expect(listedTools(names)).toEqual(want));
  }

  test("TOOL_NAMES are the names the existing probes use, without the advisor", () => {
    expect(TOOL_NAMES).toEqual({ jevApi: "mcp__jev-api__request", graphmind: "mcp__graphmind__gm_search" });
  });
});

describe("advisorConfigured", () => {
  const rows: Array<[string, Array<string | undefined>, boolean]> = [
    ["a non-empty advisorModel", ["{\"advisorModel\":\"fable\"}"], true],
    ["an empty advisorModel", ["{\"advisorModel\":\"\"}"], false],
    ["a non-string advisorModel", ["{\"advisorModel\":true}"], false],
    ["malformed first scope, set in the next", ["{", "{\"advisorModel\":\"opus\"}"], true],
    ["missing files and no key", [undefined, "{}"], false],
  ];

  for (const [name, texts, want] of rows) {
    test(name, () => expect(advisorConfigured(texts)).toBe(want));
  }
});

describe("pluginEnabled", () => {
  /** One settings text with the given `enabledPlugins` entries. */
  const s = (entries: Record<string, unknown>) => JSON.stringify({ enabledPlugins: entries });

  const rows: Array<[string, Array<string | undefined>, boolean]> = [
    ["enabled in the only scope", [s({ "ponytail@m": true })], true],
    ["the most specific scope with an entry decides: local false beats project true", [s({ "ponytail@m": false }), s({ "ponytail@m": true })], false],
    ["a scope without an entry is skipped", [s({ "other@m": true }), s({ "ponytail@m": true })], true],
    ["a missing file is skipped", [undefined, s({ "ponytail@m": true })], true],
    ["malformed JSON is skipped", ["{not json", s({ "ponytail@m": true })], true],
    ["enabledPlugins that is no object is skipped", [JSON.stringify({ enabledPlugins: true }), s({ "ponytail@m": true })], true],
    ["a false entry disables", [s({ "ponytail@m": false })], false],
    ["a true entry of any marketplace enables", [s({ "ponytail@a": false, "ponytail@b": true })], true],
    ["a name that only starts with the plugin's does not count", [s({ "ponytail-extra@m": true })], false],
    ["a non-boolean true does not enable", [s({ "ponytail@m": "true" })], false],
    ["no entry anywhere", [s({}), undefined, "null"], false],
    ["no settings at all", [], false],
  ];

  for (const [name, texts, want] of rows) {
    test(name, () => expect(pluginEnabled(texts, "ponytail")).toBe(want));
  }

  /** chisle uses the same rule (its user settings hold `"chisle@chisle": true`). */
  const chisleRows: Array<[string, Array<string | undefined>, boolean]> = [
    ["chisle enabled", [s({ "chisle@chisle": true })], true],
    ["chisle disabled locally although the project enables it", [s({ "chisle@chisle": false }), s({ "chisle@chisle": true })], false],
    ["a name that only starts with chisle does not count", [s({ "chisle-extra@m": true })], false],
  ];

  for (const [name, texts, want] of chisleRows) {
    test(name, () => expect(pluginEnabled(texts, "chisle")).toBe(want));
  }
});

describe("binaryCandidates", () => {
  const rows: Array<[string, string | undefined, string | undefined, Array<string>]> = [
    ["PATH dirs in order, then ~/.local/bin", "/usr/bin:/bin", "/home/u", ["/usr/bin/coderabbit", "/bin/coderabbit", "/home/u/.local/bin/coderabbit"]],
    ["empty dirs are skipped", "/usr/bin::/bin:", undefined, ["/usr/bin/coderabbit", "/bin/coderabbit"]],
    ["duplicates are dropped", "/home/u/.local/bin:/usr/bin", "/home/u", ["/home/u/.local/bin/coderabbit", "/usr/bin/coderabbit"]],
    ["a trailing slash is not doubled", "/opt/cr/", undefined, ["/opt/cr/coderabbit"]],
    ["no PATH, no home", undefined, undefined, []],
    ["no PATH, a home", undefined, "/home/u", ["/home/u/.local/bin/coderabbit"]],
  ];

  for (const [name, pathVar, home, want] of rows) {
    test(name, () => expect(binaryCandidates("coderabbit", pathVar, home)).toEqual(want));
  }
});

describe("coderabbitAuthenticated", () => {
  const rows: Array<[string, string, boolean]> = [
    ["authenticated true", JSON.stringify({ authenticated: true }), true],
    ["authenticated false", JSON.stringify({ authenticated: false }), false],
    ["a string true does not count", JSON.stringify({ authenticated: "true" }), false],
    ["an NDJSON line with authenticated true", `${JSON.stringify({ type: "status" })}\n${JSON.stringify({ authenticated: true, user: "redacted" })}`, true],
    ["pretty-printed JSON", JSON.stringify({ authenticated: true }, null, 2), true],
    ["an array is no status object", JSON.stringify([{ authenticated: true }]), false],
    ["empty output", "", false],
    ["garbage", "not json at all", false],
  ];

  for (const [name, stdout, want] of rows) {
    test(name, () => expect(coderabbitAuthenticated(stdout)).toBe(want));
  }
});

/** A remaining review count's key (mirrors environment.ts). */
const REMAINING = /remaining|left|available/i;
/** A used review count's key. */
const USED = /used/i;
/** A review limit's key. */
const LIMIT = /limit|cap|max|quota|total|allowance/i;

/**
 * Whether a key counts for the review allowance.
 *
 * @param k - The key.
 * @param scope - Whether an enclosing key mentioned reviews.
 * @returns True when it counts.
 */
const inReview = (k: string, scope: boolean): boolean => (scope || /review/i.test(k)) && !/credit/i.test(k);

/**
 * The same value with every review allowance used up: remaining counts 0, used counts equal to their limit.
 *
 * @param v - A parsed usage value.
 * @param scope - Whether an enclosing key mentioned reviews.
 * @returns The exhausted copy.
 */
function exhaust(v: unknown, scope = false): unknown {
  if (Array.isArray(v)) {
    return v.map((x) => exhaust(x, scope));
  }

  if (typeof v !== "object" || v === null) {
    return v;
  }

  const o = v as Record<string, unknown>;
  const limitKey = Object.keys(o).find((k) => inReview(k, scope) && typeof o[k] === "number" && LIMIT.test(k) && !USED.test(k) && o[k] > 0);

  return Object.fromEntries(
    Object.entries(o).map(([k, x]) => {
      if (inReview(k, scope) && typeof x === "number" && REMAINING.test(k)) {
        return [k, 0];
      }

      if (inReview(k, scope) && typeof x === "number" && USED.test(k) && limitKey !== undefined) {
        return [k, o[limitKey]];
      }

      return [k, exhaust(x, inReview(k, scope))];
    }),
  );
}

/**
 * The fixture text with its allowance used up, in the same form (one JSON value, or NDJSON lines).
 *
 * @param text - The usage output.
 * @returns The exhausted output.
 */
function exhaustText(text: string): string {
  try {
    return JSON.stringify(exhaust(JSON.parse(text)));
  } catch {
    return text.split("\n").filter((l) => l.trim() !== "").map((l) => JSON.stringify(exhaust(JSON.parse(l)))).join("\n");
  }
}

describe("coderabbitAllowanceLeft", () => {
  test("the captured usage output has allowance left", () => {
    expect(coderabbitAllowanceLeft(FIXTURE)).toBe(true);
  });

  test("the captured output with its allowance field used up has none left", () => {
    expect(exhaustText(FIXTURE)).not.toBe(JSON.stringify(JSON.parse(FIXTURE)));
    expect(coderabbitAllowanceLeft(exhaustText(FIXTURE))).toBe(false);
  });

  const rows: Array<[string, string, boolean]> = [
    ["remaining 0 under reviews", JSON.stringify({ reviews: { remaining: 0 } }), false],
    ["remaining 1 under reviews", JSON.stringify({ reviews: { remaining: 1 } }), true],
    ["a negative remaining count on a review key", JSON.stringify({ reviewsRemaining: -1 }), false],
    ["used equal to the limit", JSON.stringify({ reviews: { used: 5, limit: 5 } }), false],
    ["used one below the limit", JSON.stringify({ reviews: { used: 4, limit: 5 } }), true],
    ["a limit of 0 is unknown, not exhausted", JSON.stringify({ reviews: { used: 5, limit: 0 } }), true],
    ["credits do not count", JSON.stringify({ credits: { remaining: 0 }, reviews: { credits: { remaining: 0 } } }), true],
    ["a remaining count outside any review key does not count", JSON.stringify({ seats: { remaining: 0 } }), true],
    ["a missing field means unknown", JSON.stringify({ plan: "pro" }), true],
    ["an exhausted second NDJSON line", `${JSON.stringify({ plan: "pro" })}\n${JSON.stringify({ reviews: { remaining: 0 } })}`, false],
    ["garbage means unknown", "rate limited, try later", true],
    ["empty output means unknown", "", true],
  ];

  for (const [name, stdout, want] of rows) {
    test(name, () => expect(coderabbitAllowanceLeft(stdout)).toBe(want));
  }
});

describe("compactionMark", () => {
  /** A user row. */
  const user = (text: string): SessionMessage => ({ role: "user", text });
  /** An assistant row. */
  const assistant = (text: string): SessionMessage => ({ role: "assistant", text });
  const one = `${COMPACTION_PREFIX} Summary one.`;
  const two = `${COMPACTION_PREFIX} Summary two.`;

  test("COMPACTION_PREFIX is Claude Code's summary opening", () => {
    expect(COMPACTION_PREFIX).toBe("This session is being continued from a previous conversation that ran out of context.");
  });

  const rows: Array<[string, Array<SessionMessage>, string]> = [
    ["no rows", [], "0:"],
    ["no summary", [user("hi"), assistant("hello")], "0:"],
    ["one summary", [user(one), user("go on"), assistant("ok")], `1:${one}`],
    ["two summaries: the count and the last text", [user(one), user("x"), user(two), assistant("ok")], `2:${two}`],
    ["an assistant row with the prefix does not count", [assistant(one)], "0:"],
    ["a user row with the prefix later in its text does not count", [user(`quoted: ${COMPACTION_PREFIX}`)], "0:"],
  ];

  for (const [name, input, want] of rows) {
    test(name, () => expect(compactionMark(input)).toBe(want));
  }
});
