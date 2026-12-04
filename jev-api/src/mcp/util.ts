import type { Json } from "../shared/basics.js";
import { TOOL } from "./types.js";
import type { ToolResult } from "./types.js";

/** The most bytes the server reads of one HTTP body or one Haiku child's stdout. */
export const MAX_BODY_BYTES = 1_048_576;

/**
 * Parses JSON without throwing.
 *
 * @param text - The raw text.
 * @param reviver - Optional `JSON.parse` reviver; its third argument carries a primitive's source text where the runtime supports it.
 * @returns The parsed value, or undefined when the text is not JSON (valid JSON never parses to undefined).
 */
export function json(text: string, reviver?: (key: string, value: Json, context?: { source?: string }) => Json) {
  try {
    return JSON.parse(text, reviver) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Builds a tool error: the server sends its `deny` text as an `isError` result.
 *
 * @param reason - What went wrong.
 * @returns The error answer, its text prefixed with the tool name.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export function fail(reason: string): ToolResult {
  return { deny: `${TOOL}: ${reason}` };
}

/**
 * The message of a thrown value.
 *
 * @param err - What was thrown or rejected.
 * @returns Its message, or the value as text.
 */
export function message(err: unknown) {
  if (err instanceof Error) {
    return err.message;
  }

  try {
    return String(err);
  } catch {
    return "unknown error";
  }
}
