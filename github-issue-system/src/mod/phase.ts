/** Where a ticket stands. */
export type Phase = "queued" | "building" | "reviewing" | "fixing" | "checks" | "conflict" | "attention" | "waiting" | "merged" | "stuck";

/** A ticket's phase with an optional detail line. */
export type TicketState = { phase: Phase; detail?: string };

/** The pane text of each phase. */
export const PHASE_TEXT = {
  queued: "queued",
  building: "building",
  reviewing: "reviewing",
  fixing: "fixing review findings",
  checks: "checks failed",
  conflict: "merge conflict",
  attention: "needs attention",
  waiting: "waiting",
  merged: "merged",
  stuck: "stuck",
} satisfies Record<Phase, string>;

/**
 * The pane group of a phase: 0 active, 1 queued, 2 merged or stuck.
 *
 * @param phase - The phase.
 * @returns The group.
 */
export const phaseGroup = (phase: Phase) => (phase === "queued" ? 1 : phase === "merged" || phase === "stuck" ? 2 : 0);

/**
 * A ticket state.
 *
 * @param phase - The phase.
 * @param detail - The detail line.
 * @returns The state.
 */
export const ticketPhase = (phase: Phase, detail?: string) => ({ phase, detail }) satisfies TicketState;
