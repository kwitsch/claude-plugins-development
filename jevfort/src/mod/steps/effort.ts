import { redraw } from "../state/ui.js";
import type { Step } from "../engine/hooks.js";
import type { Io } from "../engine/io.js";
import type { Effort } from "../effort/effort.js";
import { modelFamily } from "../effort/estimate.js";
import { EVERY_TURN_MODELS } from "../policy.js";
import type { StepEnv } from "./types.js";

/**
 * Writes the effort decision to the debug log.
 *
 * @param io - The engine.
 * @param e - The step.
 * @param source - Where the decision came from.
 * @param chosen - The chosen effort, undefined for unchanged.
 */
export function debugEffort(io: Io, e: Step, source: string, chosen: string | undefined) {
  io.log(`effort ${e.agentId ? `(agent ${e.agentId}) ` : ""}${String(e.model)}: session ${String(e.effort)} → ${chosen ?? "unchanged"} · ${source}`);
}

/**
 * The step with the turn's effort, when it chose one.
 *
 * @param env - The step.
 * @param step - The step to send on.
 * @returns The step.
 */
export const routed = (env: StepEnv, step: Step) => (env.turn.effort ? { ...step, effort: env.turn.effort } : step);

/**
 * Applies the effort a Haiku/Fable loop's first turn held, when this turn is such a later turn.
 *
 * @param env - The step.
 * @returns True when an effort was held.
 */
export function holdEffort(env: StepEnv) {
  const { io, e, ses, turn } = env;
  const first = ses.firstTurns.get(e.agentId ?? "");
  const family = modelFamily(e.model);
  const held = family && !EVERY_TURN_MODELS.includes(family) && first?.effort && first.family === family && first.from === e.effort ? first.effort : undefined;

  if (!held) {
    return false;
  }

  if (held !== e.effort) {
    turn.effort = held;
  }

  debugEffort(io, e, "held", held);

  if (!e.agentId) {
    ses.band.chosen = held;

    redraw(io);
  }

  return true;
}

/**
 * Applies an estimate: the turn's effort, the band and the debug line.
 *
 * @param env - The step.
 * @param effort - The estimated effort.
 * @param source - Where the estimate came from.
 */
export function applyEstimate(env: StepEnv, effort: Effort, source: string) {
  const { io, e, ses, turn } = env;
  const { autoOff } = ses;

  debugEffort(io, e, `${source}${autoOff ? " · auto off" : ""}`, autoOff ? undefined : effort);

  turn.effort = autoOff || effort === e.effort ? undefined : effort;

  if (!e.agentId) {
    ses.band.chosen = autoOff ? undefined : effort;

    redraw(io);
  }
}
