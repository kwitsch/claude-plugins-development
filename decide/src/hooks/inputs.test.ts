import { describe, expect, it } from "vitest";
import { baseName, CUT_NOTE, PANE_ID, PANE_MAX_BYTES, paneMarkdown, parseHeadlessInput, parsePaneInput, utf8Bytes } from "./inputs.ts";

const MODE_ERROR = { error: "mode must be on, off or status" };
const ACTION_ERROR = { error: "action must be open or close" };
const PATH_ERROR = { error: "path must be an absolute path to a .md file" };
const DOTS_ERROR = { error: "path must not contain a .. segment" };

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

describe("parsePaneInput", () => {
  const rows: Array<[string, unknown, unknown]> = [
    ["open an absolute .md path", { action: "open", path: "/p/docs/a.md" }, { action: "open", path: "/p/docs/a.md" }],
    ["open a .MD path (case-insensitive)", { action: "open", path: "/p/A.MD" }, { action: "open", path: "/p/A.MD" }],
    ["open a Windows absolute path", { action: "open", path: String.raw`C:\p\a.md` }, { action: "open", path: String.raw`C:\p\a.md` }],
    ["close", { action: "close" }, { action: "close" }],
    ["close ignores a path", { action: "close", path: "/p/a.md" }, { action: "close" }],
    ["missing action", {}, ACTION_ERROR],
    ["unknown action", { action: "show", path: "/p/a.md" }, ACTION_ERROR],
    ["null input", null, ACTION_ERROR],
    ["open without a path", { action: "open" }, PATH_ERROR],
    ["open a relative path", { action: "open", path: "docs/a.md" }, PATH_ERROR],
    ["open a non-.md file", { action: "open", path: "/p/a.txt" }, PATH_ERROR],
    ["open a path with a .. segment", { action: "open", path: "/p/../a.md" }, DOTS_ERROR],
  ];

  it.each(rows)("%s", (_name, input, want) => {
    expect(parsePaneInput(input)).toEqual(want);
  });
});

describe("pane constants", () => {
  it("pin the pane id and the file cap", () => {
    expect(PANE_ID).toBe("decide-file");
    expect(PANE_MAX_BYTES).toBe(1_048_576);
  });
});

describe("utf8Bytes", () => {
  const rows: Array<[string, number]> = [
    ["", 0],
    ["a\u007F", 2],
    ["\u0080߿", 4],
    ["ࠀ�", 6],
    ["\u{10000}\u{10FFFF}", 8],
    ["\uD800", 3],
  ];

  it.each(rows)("%j → %i", (text, want) => {
    expect(utf8Bytes(text)).toBe(want);
    expect(utf8Bytes(text)).toBe(new TextEncoder().encode(text).length);
  });
});

describe("baseName", () => {
  const rows: Array<[string, string]> = [
    ["/p/docs/plan.md", "plan.md"],
    [String.raw`C:\p\a.md`, "a.md"],
    ["/p/bad\u0007name.md", "badname.md"],
  ];

  it.each(rows)("%j → %s", (path, want) => {
    expect(baseName(path)).toBe(want);
  });
});

describe("paneMarkdown", () => {
  it("keeps a short text", () => {
    expect(paneMarkdown("# T\n\ntext", 100)).toBe("# T\n\ntext");
  });

  it("turns CRLF and CR into LF", () => {
    expect(paneMarkdown("a\r\nb\rc", 100)).toBe("a\nb\nc");
  });

  it("drops control characters but keeps tab and newline", () => {
    expect(paneMarkdown("a\u0007b\tc\u009bd\ne", 100)).toBe("ab\tcd\ne");
  });

  it("a text of exactly max code points stays whole", () => {
    expect(paneMarkdown("x".repeat(50), 50)).toBe("x".repeat(50));
  });

  it("a longer text is cut to max code points, closing with the cut note", () => {
    const out = paneMarkdown("x".repeat(100), 50);

    expect(Array.from(out).length).toBe(50);
    expect(out.endsWith(`\n\n${CUT_NOTE}`)).toBe(true);
    expect(out.startsWith("xxxx")).toBe(true);
  });
});
