import { describe, expect, it } from "vitest";
import { baseName, CUT_NOTE, loadPaneFile, PANE_ID, PANE_MAX_BYTES, paneMarkdown, parseHeadlessInput, utf8Bytes } from "./inputs.ts";
import type { PaneFs } from "./inputs.ts";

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

const fakeFs = (st: { isLink?: boolean; kind?: string; size?: number }, text: string, reads: Array<number>) =>
  ({
    stat: async () => ({ isLink: st.isLink ?? false, kind: st.kind ?? "file", size: st.size ?? text.length }),
    read: async (_p: string, o: { length: number }) => {
      reads.push(o.length);

      return text.slice(0, o.length);
    },
  }) satisfies PaneFs;

describe("loadPaneFile", () => {
  it("loads a regular file with a bounded read and names the pane after it", async () => {
    const reads: Array<number> = [];

    expect(await loadPaneFile(fakeFs({}, "# Plan", reads), "/p/docs/plan.md")).toEqual({ text: "# Plan", title: "plan.md" });

    expect(reads).toEqual([PANE_MAX_BYTES + 1]);
  });

  it.each([
    { name: "a symbolic link", st: { isLink: true } },
    { name: "a directory", st: { kind: "dir" } },
    { name: "a file over the cap", st: { size: PANE_MAX_BYTES + 1 } },
  ])("refuses $name without reading it", async ({ st }) => {
    const reads: Array<number> = [];

    expect(await loadPaneFile(fakeFs(st, "x", reads), "/p/a.md")).toBeUndefined();

    expect(reads).toEqual([]);
  });

  it("refuses a file that grew past the cap after the stat", async () => {
    expect(await loadPaneFile(fakeFs({ size: 10 }, "x".repeat(PANE_MAX_BYTES + 1), []), "/p/a.md")).toBeUndefined();
  });
});
