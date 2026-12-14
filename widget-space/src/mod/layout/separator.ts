/**
 * Reads the stored statusbar separator choice: `false` is off, anything else (missing, not a boolean, `null`) is on.
 *
 * @param value - What `$.store` holds under `separator`.
 * @returns Whether the statusbar widgets are apart by a separator.
 */
export const readSeparator = (value: unknown) => value !== false;
