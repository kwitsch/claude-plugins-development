import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { describe, expect, test } from "vitest";
import { coderabbitAllowanceLeft, coderabbitAuthenticated } from "./coderabbit.ts";
import { COMPACTION_PREFIX, compactionMark } from "./compaction.ts";
import { advisorConfigured, binaryCandidates, listedTools, pluginEnabled, TOOL_NAMES } from "./environment.ts";

type Json = string | number | boolean | null | undefined | Array<Json> | { [key: string]: Json };

type SessionMessage = Parameters<typeof compactionMark>[0][number];

const FIXTURE = readFileSync(new NodeURL("../../test/fixtures/coderabbit-usage.json", import.meta.url), "utf8");

describe("listedTools", () => {
  const none = { graphmind: false };

  const rows: Array<[string, Array<string>, { graphmind: boolean }]> = [
    ["nothing listed", [], none],
    ["jev-api only adds no flag", ["mcp__plugin_jev-api_jev__request"], none],
    ["graphmind only", ["mcp__graphmind__gm_search"], { graphmind: true }],
    ["both among others", ["Read", "mcp__plugin_jev-api_jev__request", "advisor", "mcp__graphmind__gm_search", "mcp__other__x"], { graphmind: true }],
    ["similar names do not count", ["mcp__plugin_jev-api_jev__request_x", "advisor2", "mcp__graphmind__gm_fn"], none],
  ];

  test.each(rows)("%s", (_name, names, want) => expect(listedTools(names)).toEqual(want));

  test("TOOL_NAMES are the names the existing probes use, without the advisor", () => {
    expect(TOOL_NAMES).toEqual({ jevApi: "mcp__plugin_jev-api_jev__request", graphmind: "mcp__graphmind__gm_search" });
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

  test.each(rows)("%s", (_name, texts, want) => expect(advisorConfigured(texts)).toBe(want));
});

const settingsJson = (entries: Record<string, Json>) => JSON.stringify({ enabledPlugins: entries });

describe("pluginEnabled", () => {
  const rows: Array<[string, Array<string | undefined>, boolean]> = [
    ["enabled in the only scope", [settingsJson({ "ponytail@m": true })], true],
    ["the most specific scope with an entry decides: local false beats project true", [settingsJson({ "ponytail@m": false }), settingsJson({ "ponytail@m": true })], false],
    ["a scope without an entry is skipped", [settingsJson({ "other@m": true }), settingsJson({ "ponytail@m": true })], true],
    ["a missing file is skipped", [undefined, settingsJson({ "ponytail@m": true })], true],
    ["malformed JSON is skipped", ["{not json", settingsJson({ "ponytail@m": true })], true],
    ["enabledPlugins that is no object is skipped", [JSON.stringify({ enabledPlugins: true }), settingsJson({ "ponytail@m": true })], true],
    ["a false entry disables", [settingsJson({ "ponytail@m": false })], false],
    ["a true entry of any marketplace enables", [settingsJson({ "ponytail@a": false, "ponytail@b": true })], true],
    ["a name that only starts with the plugin's does not count", [settingsJson({ "ponytail-extra@m": true })], false],
    ["a non-boolean true does not enable", [settingsJson({ "ponytail@m": "true" })], false],
    ["no entry anywhere", [settingsJson({}), undefined, "null"], false],
    ["no settings at all", [], false],
  ];

  test.each(rows)("%s", (_name, texts, want) => expect(pluginEnabled(texts, "ponytail")).toBe(want));

  const chisleRows: Array<[string, Array<string | undefined>, boolean]> = [
    ["chisle enabled", [settingsJson({ "chisle@chisle": true })], true],
    ["chisle disabled locally although the project enables it", [settingsJson({ "chisle@chisle": false }), settingsJson({ "chisle@chisle": true })], false],
    ["a name that only starts with chisle does not count", [settingsJson({ "chisle-extra@m": true })], false],
  ];

  test.each(chisleRows)("%s", (_name, texts, want) => expect(pluginEnabled(texts, "chisle")).toBe(want));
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

  test.each(rows)("%s", (_name, pathVar, home, want) => expect(binaryCandidates("coderabbit", pathVar, home)).toEqual(want));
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

  test.each(rows)("%s", (_name, stdout, want) => expect(coderabbitAuthenticated(stdout)).toBe(want));
});

const REMAINING = /remaining|left|available/i;
const USED = /used/i;
const LIMIT = /limit|cap|max|quota|total|allowance/i;

const inReview = (k: string, scope: boolean): boolean => (scope || /review/i.test(k)) && !/credit/i.test(k);

function exhaust(v: Json, scope = false): Json {
  if (Array.isArray(v)) {
    return v.map((x) => exhaust(x, scope));
  }

  if (typeof v !== "object" || v === null) {
    return v;
  }

  const o: Record<string, Json> = Object.fromEntries(Object.entries(v));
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

  test.each(rows)("%s", (_name, stdout, want) => expect(coderabbitAllowanceLeft(stdout)).toBe(want));
});

const user = (text: string): SessionMessage => ({ role: "user", text, toolUses: [] });
const assistant = (text: string): SessionMessage => ({ role: "assistant", text, toolUses: [] });

describe("compactionMark", () => {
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

  test.each(rows)("%s", (_name, input, want) => expect(compactionMark(input)).toBe(want));
});
