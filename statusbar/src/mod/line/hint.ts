const HINTS = ["(shift+tab to cycle)", "esc to interrupt"];

/**
 * Removes the `(shift+tab to cycle)` and `esc to interrupt` hints from the prompt hint line and tidies the separators they leave.
 *
 * @param hint - The hint line as the engine draws it.
 * @returns The line without those hints; the line itself when it has none.
 */
export const withoutHints = (hint: string) => {
  if (!HINTS.some((text) => hint.includes(text))) {
    return hint;
  }

  return HINTS.reduce((line, text) => line.replaceAll(text, ""), hint)
    .split(" · ")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(" · ");
};
