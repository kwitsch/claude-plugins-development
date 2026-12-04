import { describe, expect, it } from "vitest";
import { CUT_MARGIN_TOKENS, cutHead, cutState, estimateTokens, stateForBudget } from "./cut.ts";
import { LATENCY_LINEAR_MS, LATENCY_MARGIN, LATENCY_QUADRATIC_MS, MIN_BUDGET_TOKENS, timeBudgetTokens } from "./latency.ts";
import { PROMPT_OVERHEAD_TOKENS } from "./limits.ts";
import { aimHundreds, isTooBig, preflightError, refusedDensity, tooBigError } from "./refusal.ts";

describe("isTooBig", () => {
  it("tells the server's context refusal from a tool result", () => {
    expect(isTooBig({ tooBig: { tokens: 40_000, limit: 32_767, chars: 1, questionsChars: 1 } })).toBe(true);
    expect(isTooBig({ result: "[]" })).toBe(false);
    expect(isTooBig({ deny: "request: x", tooBig: "no object" })).toBe(false);
  });
});

const latency = (t: number): number => (LATENCY_LINEAR_MS * t + LATENCY_QUADRATIC_MS * t * t) * LATENCY_MARGIN;

describe("timeBudgetTokens", () => {
  it("is the largest token count whose modelled latency fits the timeout", () => {
    for (const timeoutMs of [5000, 20_000, 30_000]) {
      const t = timeBudgetTokens(timeoutMs);

      expect(latency(t)).toBeLessThanOrEqual(timeoutMs);
      expect(latency(t + 1)).toBeGreaterThan(timeoutMs);
    }
  });

  it("never shrinks below the floor", () => {
    expect(timeBudgetTokens(1)).toBe(MIN_BUDGET_TOKENS);
    expect(latency(MIN_BUDGET_TOKENS)).toBeGreaterThan(1);
  });
});

describe("estimates and cuts", () => {
  it("estimateTokens rounds the characters up to whole tokens and adds the fixed overhead", () => {
    expect(estimateTokens(10, 3)).toBe(4 + PROMPT_OVERHEAD_TOKENS);
    expect(estimateTokens(9, 3)).toBe(3 + PROMPT_OVERHEAD_TOKENS);
    expect(estimateTokens(0, 3)).toBe(PROMPT_OVERHEAD_TOKENS);
  });

  it("cutState returns a state that fits unchanged", () => {
    expect(cutState("abc", 3)).toBe("abc");
    expect(cutState("", 0)).toBe("");
  });

  it("cutState keeps six tenths from the start and the rest from the end, naming what it dropped", () => {
    expect(cutState("a".repeat(60) + "b".repeat(40), 10)).toBe("aaaaaa\n[... 90 characters omitted ...]\nbbbb");
  });

  it("cutState never leaves half a surrogate pair at either cut", () => {
    const state = "😀".repeat(10);

    expect(cutState(state, 5)).toBe("😀\n[... 16 characters omitted ...]\n😀");
    expect(cutState(state, 3)).toBe("😀\n[... 18 characters omitted ...]\n");
  });

  it("cutHead keeps a text that fits and cuts a longer one to the limit", () => {
    expect(cutHead("abc", 3)).toBe("abc");
    expect(cutHead("abcdef", 4)).toBe("abcd");
    expect(cutHead("", 0)).toBe("");
  });

  it("cutHead never leaves half a surrogate pair at its end", () => {
    expect(cutHead("a😀b", 2)).toBe("a");
    expect(cutHead("a😀b", 3)).toBe("a😀");
  });

  it("stateForBudget keeps the overhead and the margin free and never goes below zero", () => {
    expect(stateForBudget(1000 + PROMPT_OVERHEAD_TOKENS + CUT_MARGIN_TOKENS, 3, 100)).toBe(2900);
    expect(stateForBudget(1000 + PROMPT_OVERHEAD_TOKENS + CUT_MARGIN_TOKENS, 2.5, 0)).toBe(2500);
    expect(stateForBudget(50, 3, 0)).toBe(0);
    expect(stateForBudget(2000, 3, 1_000_000)).toBe(0);
  });

  it("refusedDensity is the refused prompt's characters over its tokens less the overhead, and aimHundreds rounds down", () => {
    expect(refusedDensity({ tokens: 1000 + PROMPT_OVERHEAD_TOKENS, limit: 500, chars: 3000, questionsChars: 0 })).toBe(3);
    expect(aimHundreds(2999)).toBe(2900);
    expect(aimHundreds(99)).toBe(0);
  });
});

describe("refusal texts", () => {
  const refused = { tokens: 40_000 + PROMPT_OVERHEAD_TOKENS, limit: 32_767, chars: 120_000, questionsChars: 100 };

  it("tooBigError names the exact numbers and aims at the smaller of the refused limit and the timeout's budget", () => {
    expect(tooBigError(refused, 50_000)).toEqual({ deny: "request: state too large for System One: the request has 40026 tokens, the limit is 32767; shorten the state to about 97900 characters" });
    expect(tooBigError(refused, 10_000 + PROMPT_OVERHEAD_TOKENS + CUT_MARGIN_TOKENS)).toEqual({ deny: "request: state too large for System One: the request has 40026 tokens, the limit is 32767; shorten the state to about 29900 characters" });
  });

  it("preflightError names the server's limit, the timeout with a size, or only the timeout at the floor", () => {
    expect(preflightError(40_000, 32_767, 32_767, 20_000, 12_345)).toEqual({ deny: "request: state too large for System One: at least 40000 tokens, the limit is 32767; shorten the state to about 12300 characters" });
    expect(preflightError(9000, 5000, 32_767, 5000, 14_999)).toEqual({ deny: "request: state too large for the timeout of 5 s: at least 9000 tokens, about 5000 fit; shorten the state to about 14900 characters or raise the timeout (at most 30 s)" });
    expect(preflightError(5000, MIN_BUDGET_TOKENS, 32_767, 500, 0)).toEqual({ deny: "request: state too large for the timeout of 0.5 s: at least 5000 tokens; raise the timeout (at most 30 s)" });
  });
});
