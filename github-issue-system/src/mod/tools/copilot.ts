import { LIMITS } from "../limits.js";
import type { ToolState } from "./state.js";

const LIMIT_TEXT = /premium request|allowance|quota|usage limit|rate[-_ ]?limit|too many requests|\b429\b|session limit|weekly limit|exceeded/i;

/**
 * Whether a Copilot CLI failure text reads like an exhausted quota or rate limit (the CLI documents no exact text).
 *
 * @param text - The reviewer's error, stderr or output.
 * @returns True for a limit.
 */
export const limitHit = (text: string) => LIMIT_TEXT.test(text);

/**
 * Records that Copilot failed: a quota or rate limit pauses it for an hour, any other failure for 15 minutes.
 *
 * @param t - The tool state (changed in place).
 * @param limited - True for a limit text.
 * @param now - The time.
 */
export function markCopilot(t: ToolState, limited: boolean, now: number) {
  t.copilot = limited ? "limited" : "failing";
  t.copilotUntil = now + (limited ? LIMITS.COPILOT_LIMIT_PAUSE_MS : LIMITS.COPILOT_FAIL_PAUSE_MS);
}
