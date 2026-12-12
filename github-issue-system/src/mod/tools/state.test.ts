import { describe, expect, it } from "vitest";
import { LIMITS } from "../limits.ts";
import { limitHit, markCopilot } from "./copilot.ts";
import { freshTools, reviewerOf, toolsLine } from "./state.ts";

const T = Date.parse("2026-12-12T14:00:00Z");

const state = (over: Partial<ReturnType<typeof freshTools>> = {}) => ({ ...freshTools(), ...over });

describe("limitHit", () => {
  it.each([
    "You have exceeded your premium request allowance.",
    "Sorry, your request was rate-limited.",
    "Error: 429 Too Many Requests",
    "monthly quota reached",
    "usage limit reached for this session",
    "weekly limit: try again on Monday",
    "error: user_weekly_rate_limited",
  ])("reads %j as a limit", (text) => {
    expect(limitHit(text)).toBe(true);
  });

  it.each(["", "Error: spawn ENOENT", "Something went wrong", "I could not review this.", "context length exceeded", "timeout exceeded", "allowance for rounding"])("does not read %j as a limit", (text) => {
    expect(limitHit(text)).toBe(false);
  });
});

describe("reviewerOf", () => {
  it("copilot only while it is available or its pause is over", () => {
    expect(reviewerOf(state({ copilot: "ok" }), T)).toBe("copilot");
    expect(reviewerOf(state({ copilot: "unknown" }), T)).toBe("claude");
    expect(reviewerOf(state({ copilot: "missing" }), T)).toBe("claude");
    expect(reviewerOf(state({ copilot: "limited", copilotUntil: T + 1 }), T)).toBe("claude");
    expect(reviewerOf(state({ copilot: "limited", copilotUntil: T }), T)).toBe("copilot");
    expect(reviewerOf(state({ copilot: "failing", copilotUntil: T + 1 }), T)).toBe("claude");
    expect(reviewerOf(state({ copilot: "failing", copilotUntil: T }), T)).toBe("copilot");
  });
});

describe("markCopilot", () => {
  it("a limit pauses an hour, any other failure 15 minutes", () => {
    const a = state();
    const b = state();

    markCopilot(a, true, T);

    markCopilot(b, false, T);

    expect(a).toMatchObject({ copilot: "limited", copilotUntil: T + LIMITS.COPILOT_LIMIT_PAUSE_MS });
    expect(b).toMatchObject({ copilot: "failing", copilotUntil: T + LIMITS.COPILOT_FAIL_PAUSE_MS });
    expect(LIMITS.COPILOT_LIMIT_PAUSE_MS).toBe(3_600_000);
    expect(LIMITS.COPILOT_FAIL_PAUSE_MS).toBe(900_000);
  });
});

describe("toolsLine", () => {
  const rows: Array<[string, ReturnType<typeof state>, string]> = [
    ["nothing probed", state(), "gh: not checked · copilot: not checked · reviewer: claude"],
    ["both fine", state({ gh: "ok", copilot: "ok" }), "gh: available · copilot: available · reviewer: copilot"],
    ["copilot limit", state({ gh: "ok", copilot: "limited", copilotUntil: Date.parse("2026-12-12T14:05:00Z") }), "gh: available · copilot: usage limit until 14:05 · reviewer: claude"],
    ["copilot failing", state({ gh: "ok", copilot: "failing", copilotUntil: Date.parse("2026-12-12T14:15:00Z") }), "gh: available · copilot: failing until 14:15 · reviewer: claude"],
    ["pause over", state({ gh: "ok", copilot: "limited", copilotUntil: T - 1 }), "gh: available · copilot: retrying · reviewer: copilot"],
    ["copilot missing", state({ gh: "ok", copilot: "missing" }), "gh: available · copilot: not installed · reviewer: claude"],
    ["gh down", state({ gh: "down", ghDetail: "not logged in", copilot: "ok" }), "gh: unavailable (not logged in) · copilot: available · reviewer: copilot"],
    ["gh down without detail", state({ gh: "down" }), "gh: unavailable · copilot: not checked · reviewer: claude"],
  ];

  it.each(rows)("%s", (_name, s, line) => {
    expect(toolsLine(s, T)).toBe(line);
  });
});
