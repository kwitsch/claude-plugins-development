/**
 * Applies an Edit in memory, with the Edit tool's contract.
 *
 * @param current - The file content.
 * @param oldStr - The text to replace; an empty one is rejected (it would match everywhere).
 * @param newStr - Its replacement.
 * @param replaceAll - Replace every occurrence instead of requiring exactly one.
 * @returns The edited content, or null when `oldStr` is empty, absent or (without `replaceAll`) not unique.
 */
export function applyEdit(current: string, oldStr: string, newStr: string, replaceAll: boolean) {
  if (oldStr === "") {
    return null;
  }

  if (replaceAll) {
    return current.includes(oldStr) ? current.split(oldStr).join(newStr) : null;
  }

  const idx = current.indexOf(oldStr);

  if (idx === -1 || current.indexOf(oldStr, idx + oldStr.length) !== -1) {
    return null;
  }

  return current.slice(0, idx) + newStr + current.slice(idx + oldStr.length);
}

const lineStart = (s: string, i: number) => (i <= 0 ? 0 : s.lastIndexOf("\n", i - 1) + 1);

const lineEnd = (s: string, i: number) => {
  const nl = s.indexOf("\n", i);

  return nl === -1 ? s.length : nl + 1;
};

const MAX_WIDENINGS = 32;

/**
 * Shrinks the swap of a whole file to the smallest run of whole lines that differs. The run is widened line by line,
 * upward first, until {@link applyEdit} reproduces `formatted` from it (an empty or non-unique `old_string` never
 * does); past {@link MAX_WIDENINGS} the whole file is swapped.
 *
 * @param current - The file before the edit.
 * @param formatted - The edited and formatted file.
 * @returns The Edit strings, or null when the two texts are equal.
 */
export function shrinkSwap(current: string, formatted: string) {
  if (current === formatted) {
    return null;
  }

  const max = Math.min(current.length, formatted.length);
  let prefix = 0;

  while (prefix < max && current.charCodeAt(prefix) === formatted.charCodeAt(prefix)) {
    prefix++;
  }

  let suffix = 0;

  while (suffix < max - prefix && current.charCodeAt(current.length - 1 - suffix) === formatted.charCodeAt(formatted.length - 1 - suffix)) {
    suffix++;
  }

  let start = lineStart(current, prefix);
  let end = lineEnd(current, Math.max(prefix, current.length - suffix - 1));

  for (let i = 0; i < MAX_WIDENINGS && (start > 0 || end < current.length); i++) {
    const swap = { old_string: current.slice(start, end), new_string: formatted.slice(start, formatted.length - (current.length - end)) };

    if (applyEdit(current, swap.old_string, swap.new_string, false) === formatted) {
      return swap;
    }

    if (start > 0) {
      start = lineStart(current, start - 1);
    } else {
      end = lineEnd(current, end);
    }
  }

  return { old_string: current, new_string: formatted };
}
