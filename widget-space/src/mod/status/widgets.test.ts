import { describe, expect, it } from "vitest";
import { contextInfo, statusWidgets } from "./widgets.ts";

const base = { cwd: "/home/u/proj/sub", isGit: true, branch: "main", root: "/home/u/proj" };

const parts = (input: Parameters<typeof statusWidgets>[0], id: string) => statusWidgets(input).find((w) => w.id === id)?.parts;

const ctx = (context?: number) => parts({ ...base, context }, "context");

describe("statusWidgets", () => {
  it("returns the five statusbar widgets of widget-space in order", () => {
    expect(statusWidgets(base).map((w) => [w.plugin, w.id, w.title, w.category, w.kind])).toEqual([
      ["widget-space", "folder", "Folder", "statusbar", "statustext"],
      ["widget-space", "branch", "Branch", "statusbar", "statustext"],
      ["widget-space", "context", "Context", "statusbar", "statustext"],
      ["widget-space", "five-hour", "5-hour quota", "statusbar", "statustext"],
      ["widget-space", "seven-day", "7-day quota", "statusbar", "statustext"],
    ]);
  });

  it("shows the main checkout's name inside git and a red cwd name outside it", () => {
    expect(parts(base, "folder")).toEqual([{ text: "\u{1F4C2} proj" }]);
    expect(parts({ cwd: "/tmp/x/", isGit: false, branch: "", root: "" }, "folder")).toEqual([{ text: "\u{1F4C2} x", color: "red" }]);
  });

  it("shows the branch, prefixes a linked worktree with the tree and draws nothing outside git", () => {
    expect(parts(base, "branch")).toEqual([{ text: "\u{2387} main" }]);
    expect(parts({ ...base, worktree: true }, "branch")).toEqual([{ text: "\u{1F333} \u{2387} main" }]);
    expect(parts({ ...base, branch: "" }, "branch")).toEqual([]);
    expect(parts({ cwd: "/tmp", isGit: false, branch: "", root: "" }, "branch")).toEqual([]);
  });

  it("colors the context green up to 60, yellow up to 80, red above, and shows 0% without a figure", () => {
    expect(ctx(60)).toEqual([{ text: "\u{1F5C3}\u{FE0F} 60%", color: "green" }]);
    expect(ctx(60.6)).toEqual([{ text: "\u{1F5C3}\u{FE0F} 61%", color: "yellow" }]);
    expect(ctx(80)).toEqual([{ text: "\u{1F5C3}\u{FE0F} 80%", color: "yellow" }]);
    expect(ctx(81)).toEqual([{ text: "\u{1F5C3}\u{FE0F} 81%", color: "red" }]);
    expect(ctx()).toEqual([{ text: "\u{1F5C3}\u{FE0F} 0%" }]);
    expect(ctx(Number.NaN)).toEqual([{ text: "\u{1F5C3}\u{FE0F} 0%" }]);
  });

  it("colors the quotas green below 80, yellow from 80, red from 90 and rounds half to even", () => {
    const five = (fiveHour?: number) => parts({ ...base, fiveHour }, "five-hour");

    expect(five(79.4)).toEqual([{ text: "\u{1F554} 79%", color: "green" }]);
    expect(five(79.5)).toEqual([{ text: "\u{1F554} 80%", color: "yellow" }]);
    expect(five(2.5)).toEqual([{ text: "\u{1F554} 2%", color: "green" }]);
    expect(five(3.5)).toEqual([{ text: "\u{1F554} 4%", color: "green" }]);
    expect(five(89.6)).toEqual([{ text: "\u{1F554} 90%", color: "red" }]);
    expect(five()).toEqual([{ text: "\u{1F554} 0%" }]);
    expect(parts({ ...base, sevenDay: 85 }, "seven-day")).toEqual([{ text: "\u{1F5D3}\u{FE0F} 85%", color: "yellow" }]);
    expect(parts(base, "seven-day")).toEqual([{ text: "\u{1F5D3}\u{FE0F} 0%" }]);
  });
});

describe("contextInfo", () => {
  it("is an infotext of widget-space named context-info", () => {
    expect(contextInfo(12)).toEqual({ plugin: "widget-space", id: "context-info", title: "Context (infobar)", category: "infobar", kind: "infotext", text: "\u{1F4BE} 12%" });
  });

  it("rounds half to even and shows 0% without a figure", () => {
    expect(contextInfo(2.5).text).toBe("\u{1F4BE} 2%");
    expect(contextInfo(3.5).text).toBe("\u{1F4BE} 4%");
    expect(contextInfo(undefined).text).toBe("\u{1F4BE} 0%");
    expect(contextInfo(Number.NaN).text).toBe("\u{1F4BE} 0%");
  });
});
