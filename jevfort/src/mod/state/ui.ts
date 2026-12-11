import type { Io } from "../engine/io.js";

/** What the render hook shows besides the effort row. */
type UiState = {
  jevState: string | undefined;
  bandStale: boolean;
  shownMinutes: number | null;
};

/** The module-level band state: `jevState` is the missing tools of the last applied listing, `shownMinutes` the minutes the countdown shows. */
export const ui: UiState = { jevState: undefined, bandStale: false, shownMinutes: null };

/**
 * Asks the render hooks to draw again.
 *
 * @param io - The engine.
 */
export function redraw(io: Io) {
  io.invalidate();
}

/**
 * Shows the cache countdown's minutes, redrawing when they changed.
 *
 * @param io - The engine.
 * @param minutes - The minutes left, or null for no countdown.
 */
export function showMinutes(io: Io, minutes: number | null) {
  if (minutes === ui.shownMinutes) {
    return;
  }

  ui.shownMinutes = minutes;

  redraw(io);
}
