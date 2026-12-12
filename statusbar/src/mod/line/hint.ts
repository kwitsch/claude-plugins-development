const CYCLE = "(shift+tab to cycle)";

/**
 * Removes the `(shift+tab to cycle)` hint from the prompt hint line and tidies the separators it leaves.
 *
 * @param hint - The hint line as the engine draws it.
 * @returns The line without the cycle hint; the line itself when it has none.
 */
export const withoutCycleHint = (hint: string) => {
  if (!hint.includes(CYCLE)) {
    return hint;
  }

  return hint
    .replaceAll(CYCLE, "")
    .split(" · ")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(" · ");
};
