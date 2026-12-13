/** The places a widget can be drawn in, in the order of the `/widgets` tabs. */
export const CATEGORIES = ["AbovePrompt", "Statusbar", "PromptHint"] as const;

/**
 * Whether a value names a place.
 *
 * @param v - The value.
 * @returns True for `AbovePrompt`, `Statusbar` and `PromptHint`.
 */
export const isCategory = (v: unknown): v is (typeof CATEGORIES)[number] => CATEGORIES.some((c) => c === v);
