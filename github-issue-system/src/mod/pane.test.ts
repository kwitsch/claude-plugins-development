import { describe, expect, it } from "vitest";
import { PANE_ID, PANE_TITLE, statusLines, ticketsMarkdown } from "./pane.ts";
import type { PaneHeader, TicketRow } from "./pane.ts";
import { PHASE_TEXT } from "./phase.ts";

const TOOLS = "gh: available · copilot: usage limit until 14:05 · reviewer: claude";
const HEADER: PaneHeader = { repo: "o/r", on: true, lastTick: Date.parse("2026-12-01T12:34:56Z"), error: undefined, tools: TOOLS };
const row = (over: Partial<TicketRow> = {}): TicketRow => ({ number: 7, title: "Fix crash", url: "https://github.com/o/r/issues/7", phase: "building", rank: 0, ...over });
const lines = (rows: Array<TicketRow>, header = HEADER) => ticketsMarkdown(header, rows).split("\n");

describe("pane constants and phase texts", () => {
  it("pin the pane id and title", () => {
    expect(PANE_ID).toBe("github-issues");
    expect(PANE_TITLE).toBe("GitHub issues");
  });

  it("pin the phase texts", () => {
    expect(PHASE_TEXT).toEqual({ queued: "queued", building: "building", reviewing: "reviewing", fixing: "fixing review findings", checks: "checks failed", conflict: "merge conflict", attention: "needs attention", waiting: "waiting", merged: "merged", stuck: "stuck" });
  });
});

describe("ticketsMarkdown", () => {
  it("draws the header and a linked row with priority, phase, PR link and detail", () => {
    expect(ticketsMarkdown(HEADER, [row({ title: "Fix [crash]", phase: "fixing", priority: { level: "high", source: "jev" }, prNumber: 5, prUrl: "https://github.com/o/r/pull/5", detail: "round 2" })])).toBe(
      "**o/r** · on · last tick 12:34:56\n\ngh: available · copilot: usage limit until 14:05 · reviewer: claude\n\n- [#7 Fix \\[crash\\]](https://github.com/o/r/issues/7) · high · fixing review findings · [PR #5](https://github.com/o/r/pull/5) · round 2",
    );
  });

  it("marks a rule priority with * and an unrated ticket as unrated", () => {
    expect(lines([row({ priority: { level: "normal", source: "rule" } })])[4]).toContain(" · normal* · ");
    expect(lines([row()])[4]).toContain(" · unrated · ");
  });

  it("shows a non-GitHub URL as plain text", () => {
    expect(lines([row({ url: "http://evil.example/x" })])[4]).toBe("- #7 Fix crash · unrated · building");
  });

  it("cuts a title to 80 code points after escaping", () => {
    expect(lines([row({ title: "x".repeat(100) })])[4]).toContain(`${"x".repeat(80)}…`);
  });

  it("orders active, then queued by priority, then merged and stuck", () => {
    const rows = [
      row({ number: 1, phase: "merged", rank: 0 }),
      row({ number: 2, phase: "queued", rank: 1, priority: { level: "low", source: "jev" } }),
      row({ number: 3, phase: "queued", rank: 2, priority: { level: "high", source: "rule" } }),
      row({ number: 4, phase: "reviewing", rank: 3 }),
      row({ number: 5, phase: "stuck", rank: 4 }),
    ];

    expect(lines(rows).slice(4).map((l) => /#(\d+)/.exec(l)?.[1])).toEqual(["4", "3", "2", "1", "5"]);
  });

  it("a merged row shows no priority; a cleanup failure shows its command", () => {
    expect(lines([row({ phase: "merged", priority: { level: "high", source: "jev" } })])[4]).toBe("- [#7 Fix crash](https://github.com/o/r/issues/7) · merged");
    expect(lines([row({ phase: "attention", detail: "cleanup failed: run claude rm s1" })])[4]).toContain("needs attention · cleanup failed: run claude rm s1");
  });

  it("cuts a title before escaping: an escaped character stays whole and the ellipsis follows it", () => {
    const cutLine = lines([row({ title: `${"x".repeat(79)}*tail` })])[4] ?? "";

    expect(cutLine).toContain(`${"x".repeat(79)}${String.raw`\*`}…](`);
  });

  it("shows off, the error and an empty list", () => {
    expect(lines([], { repo: "o/r", on: false, lastTick: undefined, error: "gh api graphql failed (exit 1): HTTP 502", tools: "gh: unavailable (not logged in) · copilot: not installed · reviewer: claude" })).toEqual([String.raw`**o/r** · off · last tick never · error: gh api graphql failed \(exit 1\): HTTP 502`, "", String.raw`gh: unavailable \(not logged in\) · copilot: not installed · reviewer: claude`, "", "No tickets."]);
  });
});

describe("statusLines", () => {
  it("prints the rows as plain text", () => {
    expect(statusLines([row({ phase: "attention", detail: "dispatch failed: boom", priority: { level: "high", source: "rule" } }), row({ number: 8, title: "Add docs", rank: 1, prNumber: 9 })])).toBe("#7 Fix crash · high* · needs attention · dispatch failed: boom\n#8 Add docs · unrated · building · PR #9");
  });

  it("says when there is no ticket", () => {
    expect(statusLines([])).toBe("issues: no tickets");
  });
});
