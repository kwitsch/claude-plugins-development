/** Any JSON value. */
type Value = string | number | boolean | null | Array<Value> | { [k: string]: Value };

const LONE_SURROGATE = /^[\uD800-\uDFFF]$/;

const MARKDOWN = /[\\[\]()*_`<>#|]/g;

/**
 * Cuts a text to `max` code points, drops a lone surrogate at the cut and appends "…" when it cut.
 *
 * @param text - The text.
 * @param max - The code point budget.
 * @returns The text, or its first `max` code points plus "…".
 */
export function cut(text: string, max: number) {
  if (text.length <= max) {
    return text;
  }

  const points = Array.from(text);

  if (points.length <= max) {
    return text;
  }

  const kept = points.slice(0, max);
  const last = kept.at(-1);

  if (last !== undefined && LONE_SURROGATE.test(last)) {
    kept.pop();
  }

  return `${kept.join("")}…`;
}

/**
 * A text without C0 and C1 control characters (and DEL); `keepLines` keeps newline and tab.
 *
 * @param text - The text.
 * @param keepLines - Whether newline and tab stay.
 * @returns The printable text.
 */
export function printable(text: string, keepLines: boolean) {
  let out = "";

  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    const control = c < 0x20 || c === 0x7f || (c >= 0x80 && c <= 0x9f);

    if (!control || (keepLines && (ch === "\n" || ch === "\t"))) {
      out += ch;
    }
  }

  return out;
}

/**
 * Backslash-escapes the markdown characters `\ [ ] ( ) * _ \` < > #` and `|`.
 *
 * @param text - Untrusted text for a markdown line.
 * @returns The escaped text.
 */
export const mdEscape = (text: string) => text.replaceAll(MARKDOWN, (c) => `\\${c}`);

/**
 * Whether a value is a plain object (not null, not an array). The `Value` typing assumes the input is parsed JSON: a
 * class instance or an object holding `undefined` passes at runtime without being JSON.
 *
 * @param v - The value.
 * @returns True for a record.
 */
export const isRecord = (v: unknown): v is Record<string, Value> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The message of a thrown value.
 *
 * @param error - What was thrown.
 * @returns Its message, or its string form.
 */
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
