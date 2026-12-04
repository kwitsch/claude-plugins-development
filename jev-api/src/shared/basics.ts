/** Any JSON value. */
export type Json = string | number | boolean | null | Array<Json> | { [k: string]: Json };

export function isRecord(v: unknown): v is Record<string, Json> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function json(text: string, reviver?: (key: string, value: Json, context?: { source?: string }) => Json) {
  try {
    return JSON.parse(text, reviver) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The message of a thrown value.
 *
 * @param err - What was thrown or rejected.
 * @returns Its message, or the value as text.
 */
export function messageOf(err: unknown) {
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
 * An error with the given name, the way a caller's `doFetch` tells {@link sendRequest} its two ends from any other
 * failure: `TimeoutError` (its deadline passed) and `AbortError` (it was cancelled).
 *
 * @param name - `TimeoutError` or `AbortError`.
 * @param message - The text for the model.
 * @returns The error.
 */
export function named(name: "TimeoutError" | "AbortError", message: string) {
  return Object.assign(new Error(message), { name });
}
