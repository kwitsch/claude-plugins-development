const LONE_SURROGATE = /^[\uD800-\uDFFF]$/;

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
 * The message of a thrown value.
 *
 * @param error - What was thrown.
 * @returns Its message, or its string form.
 */
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The UTF-8 byte count of a text; a lone surrogate counts 3, as the U+FFFD it is written as.
 *
 * @param text - The text.
 * @returns Its size in UTF-8 bytes.
 */
export function utf8Bytes(text: string) {
  let n = 0;

  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;

    n += c < 128 ? 1 : c < 2048 ? 2 : c < 65_536 ? 3 : 4;
  }

  return n;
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
