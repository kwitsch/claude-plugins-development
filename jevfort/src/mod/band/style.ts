import type { Effort } from "../effort/effort.js";
import type { EffortBand } from "../state/session.js";

type BandStyle = {
  bold?: true;
  color?: "blue";
  dimColor?: true;
};

/**
 * The style of one level of the effort row: the session's effort bold, the chosen one blue, the rest dim.
 *
 * @param level - The level.
 * @param band - The session's and the chosen effort.
 * @returns The text style.
 */
export function levelStyle(level: Effort, band: EffortBand) {
  const style: BandStyle = {};

  if (level === band.configured) {
    style.bold = true;
  }

  if (level === band.chosen) {
    style.color = "blue";
  }

  if (level !== band.configured && level !== band.chosen) {
    style.dimColor = true;
  }

  return style;
}
