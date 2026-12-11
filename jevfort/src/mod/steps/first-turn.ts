import { isEffort } from "../effort/effort.js";
import { modelFamily } from "../effort/estimate.js";
import type { EstimateBounds } from "../effort/estimate.js";
import { effortQuestion, mechanicalQuestion } from "../effort/effort-questions.js";
import type { Question } from "../jev/types.js";
import { EVERY_TURN_MODELS } from "../policy.js";
import type { FirstTurn } from "../state/session.js";
import { holdEffort } from "./effort.js";
import type { StepEnv } from "./types.js";

type FirstEstimate = { estimate: EstimateBounds | undefined; heldApplied: boolean; firstTurn: FirstTurn | undefined };

/**
 * Decides at a loop's first step whether Jev estimates the effort (and asks the two questions) or the held effort applies.
 *
 * @param env - The step.
 * @param questions - The questions of this step; the effort and mechanical questions are added.
 * @returns The estimate's bounds, whether a held effort was applied and the first-turn record to fill.
 */
export function firstEstimate(env: StepEnv, questions: Record<string, Question>) {
  const { cfg, ses, e } = env;
  const out: FirstEstimate = { estimate: undefined, heldApplied: false, firstTurn: undefined };

  if (!cfg.routing || e.index !== 0 || ses.autoOff) {
    return out;
  }

  const sessionEffort = isEffort(e.effort) ? e.effort : undefined;
  const loop = e.agentId ?? "";
  const first = ses.firstTurns.get(loop);
  const family = modelFamily(e.model);
  const fresh = !first || first.family !== family;

  if (fresh) {
    out.firstTurn = { family, from: e.effort };

    ses.firstTurns.set(loop, out.firstTurn);
  }

  out.estimate = family && sessionEffort && (fresh || EVERY_TURN_MODELS.includes(family)) ? { model: family, defaultEffort: sessionEffort, ...cfg.effortRange } : undefined;

  if (out.estimate) {
    questions["effort"] = effortQuestion;
    questions["mechanical"] = mechanicalQuestion;
  } else {
    out.heldApplied = holdEffort(env);
  }

  return out;
}
