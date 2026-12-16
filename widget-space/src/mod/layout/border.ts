/**
 * Reads the stored toolbar border choice: `false` is off, anything else (missing, not a boolean, `null`) is on.
 *
 * @param value - What `$.store` holds under `border`.
 * @returns Whether the toolbar row has a round border.
 */
export const readBorder = (value: unknown) => value !== false;

/** The key of the toolbar border's checkbox in the pane. */
export const BORDER_KEY = "s:border";

/** The label of the toolbar border's checkbox, after its state glyph. */
export const BORDER_LABEL = "Border";
