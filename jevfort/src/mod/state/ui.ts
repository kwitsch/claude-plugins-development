import type { Io } from "../engine/io.js";

/** What the render hook shows besides the effort row. */
type UiState = {
  jevState: string | undefined;
  bandStale: boolean;
};

/** The module-level band state: `jevState` is the missing tools of the last applied listing. */
export const ui: UiState = { jevState: undefined, bandStale: false };

/**
 * Asks the render hooks to draw again.
 *
 * @param io - The engine.
 */
export function redraw(io: Io) {
  io.invalidate();
}
