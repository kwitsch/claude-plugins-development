/** A parsed JSON value. */
export type Json = string | number | boolean | null | ReadonlyArray<Json> | { readonly [k: string]: Json };

/**
 * Whether a value is a JSON object (not an array).
 *
 * @param v - The value.
 * @returns True for a non-null, non-array object.
 */
export const isRecord = (v: unknown): v is { readonly [k: string]: Json } => typeof v === "object" && v !== null && !Array.isArray(v);

/** The first `{` to the last `}` of a model reply. */
export const JSON_OBJECT = /\{[\s\S]*\}/;

/** The first `[` to the last `]` of a model reply. */
export const JSON_ARRAY = /\[[\s\S]*\]/;

/**
 * Parses the first match of `shape` (a JSON object or array) in a model reply; a reply without valid JSON is no
 * answer, not an error.
 *
 * @param text - The reply.
 * @param shape - The pattern of the JSON text.
 * @returns The parsed value, or undefined.
 */
export function parseJson(text: string, shape: RegExp) {
  try {
    const raw: unknown = JSON.parse(shape.exec(text)?.[0] ?? "");

    return raw;
  } catch {
    return undefined;
  }
}
