import process from "node:process";
import { elapsedMs } from "../core/call-context.js";
import { HOOK_TIMEOUT_MS } from "../core/timeouts.js";

/** Default quiet time (ms): held findings are reported once their agent made no Write/Edit for this long (F40; 5 s fixed in F34). */
export const SETTLE_MS = 20_000;

export const SETTLE_POLL_MS = 250;

export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Whether this process runs under a headless Claude Code (SDK, `claude -p`): no hold and no idle wake there.
 *
 * @returns True when `CLAUDE_CODE_ENTRYPOINT` starts with `sdk`.
 */
export function isHeadless() {
  return process.env.CLAUDE_CODE_ENTRYPOINT?.startsWith("sdk") === true;
}

/**
 * What is left of the hold of this call: the quiet time (`UNIVERSAL_LINT_SETTLE_MS`, a finite number >= 0; a test
 * and perf-harness seam, not a user setting; else `SETTLE_MS`) minus the time the agent has already been quiet, cut so
 * the hold ends at least 1 s before the call's 90 s deadline (`HOOK_TIMEOUT_MS`). In a headless run (`claude -p`:
 * `CLAUDE_CODE_ENTRYPOINT` starts with `sdk`) nothing is held: the call is awaited there, so no later edit can arrive.
 *
 * @param uptimeMs - Milliseconds since the call started (injectable for tests).
 * @param idleMs - Time since the agent's last journaled Write/Edit in ms.
 * @returns Milliseconds to wait, never negative.
 */
export function settleWaitMs(uptimeMs: number = elapsedMs(), idleMs = 0) {
  const raw = process.env.UNIVERSAL_LINT_SETTLE_MS;
  const n = raw === undefined || raw.trim() === "" ? Number.NaN : Number(raw);
  const base = Number.isFinite(n) && n >= 0 ? n : isHeadless() ? 0 : SETTLE_MS;

  return Math.max(0, Math.min(base - idleMs, HOOK_TIMEOUT_MS - 1000 - uptimeMs));
}
