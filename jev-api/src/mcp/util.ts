import process from "node:process";
import { TOOL } from "./types.js";
import type { ToolResult } from "./types.js";

/** The most bytes the server reads of one HTTP body. */
export const MAX_BODY_BYTES = 1_048_576;

/**
 * Writes one debug line to stderr (Claude Code's MCP debug log); never the answer.
 *
 * @param text - What was swallowed and why.
 */
export function debug(text: string) {
  process.stderr.write(`[jev-api] ${text}\n`);
}

/**
 * Builds a tool error: the server sends its `deny` text as an `isError` result.
 *
 * @param reason - What went wrong.
 * @returns The error answer, its text prefixed with the tool name.
 */
export function fail(reason: string) {
  const answer: ToolResult = { deny: `${TOOL}: ${reason}` };

  return answer;
}

/**
 * Builds a tool success.
 *
 * @param answers - The answers as the JSON array text.
 * @returns The success answer.
 */
export function ok(answers: string) {
  const answer: ToolResult = { result: answers };

  return answer;
}

/**
 * The error answer for a call that was abandoned or ran into its deadline.
 *
 * @param signal - The caller's signal.
 * @param timeout - The deadline signal.
 * @param timeoutMs - The deadline, for the text.
 * @param prefix - Text before the timeout reason (`fallback: ` for Haiku).
 * @returns The error answer; undefined while neither fired (cancellation wins over the deadline).
 */
export function stopped(signal: AbortSignal, timeout: AbortSignal, timeoutMs: number, prefix = "") {
  if (signal.aborted) {
    return fail("the call was abandoned");
  }

  return timeout.aborted ? fail(`${prefix}timeout after ${timeoutMs}ms`) : undefined;
}
