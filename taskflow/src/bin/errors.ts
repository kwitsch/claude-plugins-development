/** A failure reason; the caller decides how to report it (stderr + exit 1, or a blocked JSON line). */
export class ShipError extends Error {}

/** The caller's overall deadline was reached before or during a spawn. */
export class DeadlineError extends ShipError {
  /** Extra state the caller names in its blocked detail (e.g. an unpushed local merge commit). */
  note?: string;
}
