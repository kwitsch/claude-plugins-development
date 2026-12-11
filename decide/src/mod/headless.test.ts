import { describe, expect, it } from "vitest";
import { ASK_DENY, HEADLESS_ON_LINE, parseHeadlessInput } from "./headless.ts";

const MODE_ERROR = { error: "mode must be on, off or status" };

describe("parseHeadlessInput", () => {
  const rows: Array<[string, unknown, unknown]> = [
    ["on", { tool: "mcp__decide__headless", mode: "on" }, { mode: "on" }],
    ["off", { mode: "off" }, { mode: "off" }],
    ["status", { mode: "status" }, { mode: "status" }],
    ["missing mode", {}, MODE_ERROR],
    ["upper-case mode", { mode: "ON" }, MODE_ERROR],
    ["a number", { mode: 1 }, MODE_ERROR],
    ["null input", null, MODE_ERROR],
    ["a bare string", "on", MODE_ERROR],
  ];

  it.each(rows)("%s", (_name, input, want) => {
    expect(parseHeadlessInput(input)).toEqual(want);
  });
});

describe("texts the model reads from decide", () => {
  const TEXTS: Array<[string, string]> = [
    ["ASK_DENY", ASK_DENY],
    ["HEADLESS_ON_LINE", HEADLESS_ON_LINE],
  ];

  it.each(TEXTS)("%s holds no question mark and does not point at a removed skill or marker", (_name, text) => {
    expect(text.includes("?")).toBe(false);
    expect(text.includes("resolve-questions")).toBe(false);
    expect(text.includes("task complete")).toBe(false);
  });

  it("ASK_DENY and HEADLESS_ON_LINE keep the model off AskUserQuestion", () => {
    expect(ASK_DENY).toContain("Do not call AskUserQuestion. Write");
    expect(HEADLESS_ON_LINE).toContain("Never call AskUserQuestion");
  });
});
