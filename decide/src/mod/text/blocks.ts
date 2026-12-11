const FENCE = /^\s*(`{3,}|~{3,})/;

const QUOTE = /^\s{0,3}>/;

/**
 * The lines of a text with fenced code blocks (``` and ~~~, an unclosed fence runs to the end) and whole `>` quote
 * lines each replaced by a line holding one space, so paragraph breaks around them survive.
 *
 * @param text - The text.
 * @returns Its lines.
 */
export function stripBlocks(text: string) {
  const out: Array<string> = [];
  let open: string | undefined;

  for (const line of text.split(/\r?\n/)) {
    const fence = FENCE.exec(line)?.[1];

    if (open !== undefined) {
      if (fence !== undefined && fence[0] === open[0] && fence.length >= open.length && line.trim() === fence) {
        open = undefined;
      }

      out.push(" ");

      continue;
    }

    if (fence !== undefined) {
      open = fence;

      out.push(" ");

      continue;
    }

    out.push(QUOTE.test(line) ? " " : line);
  }

  return out;
}

/**
 * The blank-line separated blocks of a text, trimmed, empty ones dropped.
 *
 * @param text - The text.
 * @returns The blocks.
 */
export const blocks = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== "");

/**
 * Whitespace runs collapsed to one space, trimmed.
 *
 * @param text - The text.
 * @returns The collapsed text.
 */
export const collapse = (text: string) => text.replaceAll(/\s+/g, " ").trim();

/**
 * The blocks of a text with whitespace collapsed.
 *
 * @param text - The text.
 * @returns The paragraphs.
 */
export const paragraphs = (text: string) => blocks(text).map(collapse);
