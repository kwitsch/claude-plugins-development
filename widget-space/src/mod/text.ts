function isBreakOrControl(c: number) {
  return c < 32 || c === 127 || (c >= 128 && c <= 159) || c === 8232 || c === 8233;
}

/**
 * Cleans a text for one row: CRLF and each C0/C1 control character or line break (DEL, U+2028, U+2029 included)
 * become one space, then the text is cut to `max` code points without splitting a surrogate pair.
 *
 * @param text - The text.
 * @param max - The code point budget.
 * @returns The cleaned text, at most `max` code points.
 */
export function clean(text: string, max: number) {
  const points: Array<string> = [];

  for (const ch of text.replaceAll("\r\n", " ")) {
    if (points.length >= max) {
      break;
    }

    points.push(isBreakOrControl(ch.codePointAt(0) ?? 0) ? " " : ch);
  }

  return points.join("");
}

/**
 * The message of a thrown value.
 *
 * @param error - What was thrown.
 * @returns Its message, or its string form.
 */
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
