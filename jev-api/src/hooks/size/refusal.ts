import { stateForBudget } from "./cut.js";
import { MIN_BUDGET_TOKENS } from "./latency.js";
import { PROMPT_OVERHEAD_TOKENS } from "./limits.js";
import type { ToolResult } from "../types.js";
import { isRecord } from "../guards.js";
import { MAX_TIMEOUT_S } from "../timeout.js";
import { fail } from "../util.js";

/** The server's refusal of a prompt over its context window, with the numbers the plugin needs to react. */
export type TooBig = {
  /** Always present: tells the refusal from a tool result. */
  tooBig: {
    /** The exact tokens of the refused prompt (`n_prompt_tokens`). */
    tokens: number;
    /** The most tokens the server takes: its `n_ctx` minus one. */
    limit: number;
    /** The characters of the prompt: the state plus the questions JSON. */
    chars: number;
    /** The characters of the questions JSON alone. */
    questionsChars: number;
  };
};

/**
 * Whether an answer of {@link ask} is the server's context refusal.
 *
 * @param r - The answer.
 * @returns True for a {@link TooBig}.
 */
export function isTooBig(r: ToolResult | TooBig): r is TooBig {
  return "tooBig" in r && isRecord(r.tooBig);
}

/**
 * The exact characters per token of a prompt the server refused: its characters over the tokens it counted, less the
 * fixed overhead.
 *
 * @param refused - The server's refusal with the prompt's size.
 * @returns Characters per token; use it with {@link stateForBudget} instead of the learned density.
 */
export function refusedDensity(refused: TooBig["tooBig"]) {
  return refused.chars / (refused.tokens - PROMPT_OVERHEAD_TOKENS);
}

/**
 * A state size to name in an error: rounded down to whole hundreds of characters.
 *
 * @param chars - The characters that fit.
 * @returns Whole hundreds, at least 0.
 */
export function aimHundreds(chars: number) {
  return Math.floor(chars / 100) * 100;
}

/**
 * The refusal a tool answers when the prompt is over the server's context window and nothing else is done about it.
 *
 * @param refused - The server's refusal with the prompt's size.
 * @param budget - The tokens the call's timeout allows (with the limit known before the refusal); the aim fits it and the refused limit.
 * @returns The error answer: the exact numbers and the state size to aim for (in hundreds of characters).
 */
export function tooBigError(refused: TooBig["tooBig"], budget: number) {
  const aim = aimHundreds(stateForBudget(Math.min(budget, refused.limit), refusedDensity(refused), refused.questionsChars));

  return fail(`state too large for System One: the request has ${refused.tokens} tokens, the limit is ${refused.limit}; shorten the state to about ${aim} characters`);
}

/**
 * The refusal a tool answers when the preflight finds the prompt too large and the overflow mode is `error`: nothing was sent.
 *
 * @param estimate - The optimistic token estimate of the prompt (a lower bound).
 * @param budget - The tokens the prompt may have: the smaller of the server's limit and what the timeout allows.
 * @param limit - The server's limit in tokens (its `n_ctx` minus one).
 * @param timeoutMs - The request timeout.
 * @param aim - The state size to aim for, in characters.
 * @returns The error answer; it names the timeout when the timeout, not the server's limit, set the budget, and names no state size when the budget is the floor {@link MIN_BUDGET_TOKENS}.
 */
export function preflightError(estimate: number, budget: number, limit: number, timeoutMs: number, aim: number) {
  if (budget >= limit) {
    return fail(`state too large for System One: at least ${estimate} tokens, the limit is ${limit}; shorten the state to about ${aimHundreds(aim)} characters`);
  }

  if (budget <= MIN_BUDGET_TOKENS) {
    return fail(`state too large for the timeout of ${timeoutMs / 1000} s: at least ${estimate} tokens; raise the timeout (at most ${MAX_TIMEOUT_S} s)`);
  }

  return fail(`state too large for the timeout of ${timeoutMs / 1000} s: at least ${estimate} tokens, about ${budget} fit; shorten the state to about ${aimHundreds(aim)} characters or raise the timeout (at most ${MAX_TIMEOUT_S} s)`);
}
