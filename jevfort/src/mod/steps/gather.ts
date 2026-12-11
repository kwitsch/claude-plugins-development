import type { ToolUseSummary as ToolUse } from "claude-code";
import { nextActionQuestion } from "../candidates/actions.js";
import { buildCandidates } from "../candidates/build.js";
import { sameCall } from "../candidates/candidates.js";
import type { Candidate } from "../candidates/candidates.js";
import type { TurnContext } from "../context/transcript.js";
import { deadline } from "../jev/ask.js";
import { TIMEOUT_MS } from "../jev/timeouts.js";
import type { Question } from "../jev/types.js";
import type { StepEnv } from "./types.js";

/**
 * The actions Jev may take at the turn's first step, within `TIMEOUT_MS`, and the question that asks for one.
 *
 * @param env - The step.
 * @param ctx - The turn.
 * @param calls - The turn's tool calls.
 * @param questions - The questions of this step; the next-action question is added.
 * @returns The candidates (none when the build is late or nothing is offered).
 */
export async function gatherCandidates(env: StepEnv, ctx: TurnContext, calls: ReadonlyArray<ToolUse>, questions: Record<string, Question>) {
  const { io, cfg, ses, e, turn } = env;

  if (!cfg.bypass || ses.autoOff || ctx.command || e.index !== 0 || e.agentId) {
    return [];
  }

  const last = calls.at(-1);
  const build = buildCandidates(io, ctx.request, ctx.steps, calls, e.index, turn.cache);

  void Promise.allSettled([build]);

  const timer = deadline(io, TIMEOUT_MS);
  let candidates: Array<Candidate> = [];

  try {
    candidates = ((await Promise.race([build, timer.elapsed])) ?? []).filter((c) => !(last && sameCall(last, { tool: c.tool, input: c.input })));
  } finally {
    timer.cancel();
  }

  if (candidates.length) {
    questions["next_action"] = nextActionQuestion(candidates);
  }

  return candidates;
}
