import type { TurnContext } from "../context/transcript.js";
import { isEffort } from "../effort/effort.js";
import type { Effort } from "../effort/effort.js";
import { estimateEffort, modelFamily } from "../effort/estimate.js";
import type { EstimateModel } from "../effort/estimate.js";
import { profileOf } from "../effort/profiles.js";
import { score } from "../jev/answers.js";
import type { JevResult } from "../jev/types.js";
import { EVERY_TURN_MODELS } from "../policy.js";
import { applyEstimate, routed } from "./effort.js";
import type { StepEnv } from "./types.js";

/** The model family and fallback effort of a step that gets its own estimate. */
export type StepModel = { family: EstimateModel; fallback: Effort };

/**
 * The per-step estimate's model, when this step gets one.
 *
 * @param env - The step.
 * @returns The family and the fallback effort, or undefined.
 */
export function stepModelOf(env: StepEnv) {
  const { cfg, ses, e, turn } = env;
  const family = cfg.routing && cfg.stepEffort && e.index > 0 && !ses.autoOff && !turn.stepOff ? modelFamily(e.model) : undefined;
  const fallback = turn.initial ?? (isEffort(e.effort) ? e.effort : undefined);

  return family && fallback && EVERY_TURN_MODELS.includes(family) ? ({ family, fallback } satisfies StepModel) : undefined;
}

/**
 * The step to send on once Jev's step estimate (or its absence) is applied.
 *
 * @param env - The step.
 * @param ctx - The turn.
 * @param stepModel - The step's estimate model, undefined for none.
 * @param r - Jev's answer, undefined when none was asked.
 * @returns The step with the turn's effort.
 */
export function stepRouted(env: StepEnv, ctx: TurnContext, stepModel: StepModel | undefined, r?: JevResult) {
  const { cfg, e, turn } = env;

  if (!stepModel || !r) {
    return routed(env, e);
  }

  const { family, fallback } = stepModel;

  if (!r.ok) {
    turn.stepOff = true;

    applyEstimate(env, isEffort(e.effort) ? e.effort : fallback, `step ${e.index} · jev unavailable (${r.error}) · scoring off for this turn`);

    return routed(env, e);
  }

  turn.seen = ctx.steps.length;
  turn.seenKey = JSON.stringify(ctx.steps.at(-1));

  const answer = score(r.answers, "step_effort");
  const { profile, note } = profileOf(r.model);
  const est = estimateEffort(answer, undefined, { model: family, defaultEffort: fallback, ...cfg.effortRange }, { cuts: profile.stepCuts, mechanicalFrom: profile.mechanicalFrom });

  applyEstimate(env, est.effort, `step ${e.index} · ${est.source}${answer ? ` (score ${answer.score.toFixed(2)})` : ""}${note}`);

  return routed(env, e);
}
