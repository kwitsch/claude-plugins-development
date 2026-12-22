import { syncWidgets } from "../band/sync.js";
import { pickCandidate, singleActionQuestion } from "../candidates/actions.js";
import type { Candidate } from "../candidates/candidates.js";
import { newCache } from "../candidates/turn-cache.js";
import { clip, summarize, toolCalls } from "../context/context.js";
import { previousReply, readMessages, turnOf } from "../context/read.js";
import { stepEffortQuestion } from "../effort/effort-questions.js";
import { isEffort } from "../effort/effort.js";
import { estimateEffort } from "../effort/estimate.js";
import { profileOf } from "../effort/profiles.js";
import type { Step, StepRun } from "../engine/hooks.js";
import type { Io } from "../engine/io.js";
import { choice, noul, score } from "../jev/answers.js";
import { askJev } from "../jev/ask.js";
import { jevMissing } from "../jev/readiness.js";
import type { Question } from "../jev/types.js";
import { EVERY_TURN_MODELS, TAKE_THRESHOLD } from "../policy.js";
import type { Config } from "../state/config.js";
import type { Session } from "../state/session.js";
import { dropTurnReads, turn as turnState } from "../state/turn.js";
import { finishBypass, takePick } from "./bypass.js";
import { applyEstimate, debugEffort, holdEffort, routed } from "./effort.js";
import { firstEstimate } from "./first-turn.js";
import { gatherCandidates } from "./gather.js";
import { stepModelOf, stepRouted } from "./step-effort.js";
import type { JevState, StepEnv } from "./types.js";

/**
 * One `turn.step`: (with jev-api present) Jev's effort estimate, step estimate and bypass pick before the step goes on to the model.
 *
 * @param io - The engine.
 * @param cfg - The options.
 * @param ses - The conversation state.
 * @param e - The step.
 * @param next - The rest of the chain.
 * @yields The step's chunks.
 * @returns The step's result.
 */
export async function* runTurnStep(io: Io, cfg: Config, ses: Session, e: Step, next: (request: Step) => StepRun) {
  const go = async function*(request: Step) {
    await syncWidgets(io, cfg, ses);

    return yield* next(request);
  };

  if (e.agentId === undefined) {
    if (!turnState.running && turnState.readBetween) {
      dropTurnReads();
    }

    turnState.running = true;
  }

  if ((await jevMissing(io)).length) {
    return yield* go(e);
  }

  if (e.agentId && !cfg.subagents) {
    return yield* go(e);
  }

  const record = ses.turns.get(e.turnId) ?? { cache: newCache() };

  ses.turns.set(e.turnId, record);

  const env: StepEnv = { io, cfg, ses, e, turn: record };

  if (cfg.routing && e.index === 0 && !e.agentId) {
    ses.band = isEffort(e.effort) ? { configured: e.effort } : {};
  }

  const messages = await readMessages(io, e.agentId);

  const ctx = turnOf(messages);

  if (!ctx) {
    if (cfg.routing && e.index === 0 && !ses.autoOff) {
      holdEffort(env);
    }

    return yield* go(routed(env, e));
  }

  const stepModel = stepModelOf(env);
  const stepFrom = record.seen && record.seen <= ctx.steps.length && JSON.stringify(ctx.steps[record.seen - 1]) === record.seenKey ? record.seen : 0;
  const calls = toolCalls(ctx.steps);
  const reported = yield* finishBypass(env, ctx, calls);

  if (reported) {
    return reported;
  }

  const questions: Record<string, Question> = {};

  const candidates: Array<Candidate> = await gatherCandidates(env, ctx, calls, questions);

  const { estimate, heldApplied, firstTurn } = firstEstimate(env, questions);

  if (questions["next_action"]) {
    questions["single_action"] = singleActionQuestion;
  }

  if (stepModel) {
    questions["step_effort"] = stepEffortQuestion;
  }

  if (!Object.keys(questions).length) {
    return yield* go(stepRouted(env, ctx, stepModel));
  }

  const previous = e.index === 0 && !e.agentId ? previousReply(messages) : undefined;
  const state: JevState = { request: clip(ctx.request, 4000) };

  if (previous) {
    state.previous_reply = previous;
  }

  state.recent = summarize(ctx.steps);

  state.cwd = record.cache.cwd ??= await io.cwd();

  if (stepModel) {
    state.effort = record.effort ?? e.effort;
    state.delta = summarize(ctx.steps.slice(stepFrom));
  }

  const r = await askJev(io, state, questions);

  if (ses.autoOff && heldApplied) {
    record.effort = undefined;

    if (!e.agentId) {
      ses.band.chosen = undefined;
    }
  }

  const stepEstimate = cfg.stepEffort && estimate && EVERY_TURN_MODELS.includes(estimate.model) ? estimate : undefined;

  if (!r.ok) {
    if (estimate) {
      debugEffort(io, e, `jev unavailable (${r.error})`, undefined);
    }

    if (stepEstimate) {
      record.initial = stepEstimate.defaultEffort;
      record.stepOff = true;
    }

    return yield* go(stepRouted(env, ctx, stepModel, r));
  }

  const { profile, note } = profileOf(r.model);

  if (estimate) {
    const mechanical = noul(r.answers, "mechanical");
    const effortAnswer = score(r.answers, "effort");
    const est = estimateEffort(effortAnswer, mechanical, estimate, { cuts: profile.effortCuts, mechanicalFrom: profile.mechanicalFrom });

    if (firstTurn) {
      firstTurn.effort = est.effort;
    }

    applyEstimate(env, est.effort, `${est.source}${effortAnswer ? ` (score ${effortAnswer.score.toFixed(2)})` : ""}${note}`);

    if (!ses.autoOff && stepEstimate) {
      record.initial = est.effort;
      record.seen = ctx.steps.length;
      record.seenKey = JSON.stringify(ctx.steps.at(-1));
    }
  }

  const answer = choice(r.answers, "next_action");
  const singleAction = noul(r.answers, "single_action") ?? 0;
  const picked = pickCandidate(answer, candidates, TAKE_THRESHOLD);
  const pick = ses.autoOff || singleAction < profile.singleAction || (picked?.tool !== "Read" && picked?.tool !== "Bash") ? undefined : picked;

  if (pick) {
    return yield* takePick(env, pick);
  }

  return yield* go(stepRouted(env, ctx, stepModel, r));
}
