import { PROMPT_OVERHEAD_TOKENS } from "./limits.js";

const HEAD_SHARE = 0.6;

/** Tokens kept free below the limit when a state is cut or a size is named (the estimate is a ratio, not a tokenizer). */
export const CUT_MARGIN_TOKENS = 64;

/** The reject test assumes at most this many times the learned characters per token, never less than {@link DEFAULT_DENSITY} (capped at {@link MAX_DENSITY}): a call is refused before sending only when even this optimistic estimate does not fit. */
export const OPTIMISTIC_FACTOR = 2;

/**
 * The tokens of a prompt of `chars` characters at `density` characters per token, plus the fixed overhead.
 *
 * @param chars - The characters of the prompt.
 * @param density - Characters per token.
 * @returns Whole tokens.
 */
export function estimateTokens(chars: number, density: number) {
  return Math.ceil(chars / density) + PROMPT_OVERHEAD_TOKENS;
}

/**
 * Cuts the middle out of a state: {@link HEAD_SHARE} of `keep` from its start, the rest from its end, with a marker
 * naming what was dropped. Measured in UTF-16 units (what the token estimate counts); a surrogate pair is never split.
 *
 * @param state - The text.
 * @param keep - How many characters of it stay (at least 0).
 * @returns The state itself when it is not longer than `keep`, else head, marker and tail.
 */
export function cutState(state: string, keep: number) {
  if (state.length <= keep) {
    return state;
  }

  const headLength = Math.round(keep * HEAD_SHARE);
  const tailLength = keep - headLength;
  let head = state.slice(0, headLength);
  const last = head.charCodeAt(head.length - 1);

  if (last >= 0xd8_00 && last <= 0xdb_ff) {
    head = head.slice(0, -1);
  }

  let tail = tailLength > 0 ? state.slice(-tailLength) : "";
  const first = tail.charCodeAt(0);

  if (first >= 0xdc_00 && first <= 0xdf_ff) {
    tail = tail.slice(1);
  }

  return `${head}\n[... ${state.length - head.length - tail.length} characters omitted ...]\n${tail}`;
}

/**
 * The characters of the state that fit `budget` tokens at the learned density, with the margin kept free.
 *
 * @param budget - The tokens the prompt may have.
 * @param density - Learned characters per token.
 * @param questionsChars - The characters of the questions JSON.
 * @returns Whole characters, at least 0.
 */
export function stateForBudget(budget: number, density: number, questionsChars: number) {
  return Math.max(0, Math.floor((budget - PROMPT_OVERHEAD_TOKENS - CUT_MARGIN_TOKENS) * density) - questionsChars);
}

/**
 * The start of a text, at most `max` UTF-16 units, never ending in half a surrogate pair (a lone surrogate breaks the
 * JSON the text goes into).
 *
 * @param text - The text.
 * @param max - The most units kept.
 * @returns The text itself when it fits, else its cut start.
 */
export function cutHead(text: string, max: number) {
  if (text.length <= max) {
    return text;
  }

  const head = text.slice(0, max);
  const last = head.charCodeAt(head.length - 1);

  return last >= 0xd8_00 && last <= 0xdb_ff ? head.slice(0, -1) : head;
}
