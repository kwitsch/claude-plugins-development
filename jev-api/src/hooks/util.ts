import type { Json } from "../shared/basics.js";
import { TOOL } from "./types.js";
import type { ToolResult } from "./types.js";

/**
 * Parses JSON without throwing.
 *
 * @param text - The raw text.
 * @param reviver - Optional `JSON.parse` reviver; its third argument carries a primitive's source text where the engine supports it.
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
 * Builds a tool error: a `deny`, which the model reads as an error result (core drops a hook's own `isError`).
 *
 * @param reason - What went wrong.
 * @returns The error answer for the model.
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

/**
 * Waits for `p`, or ends at once when `signal` aborts (the shared work behind `p` goes on in the background).
 *
 * @param p - The wait.
 * @param signal - Aborts when the call is abandoned.
 * @returns Settles like `p`, or at the abort, whichever comes first; the abort listener is removed either way.
 */
export async function untilAbort(p: Promise<unknown>, signal: AbortSignal) {
  let onAbort: (() => void) | undefined;

  try {
    await Promise.race([
      p,
      new Promise<void>((resolve) => {
        if (signal.aborted) {
          resolve();
        } else {
          onAbort = resolve;

          signal.addEventListener("abort", onAbort, { once: true });
        }
      }),
    ]);
  } finally {
    if (onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}
