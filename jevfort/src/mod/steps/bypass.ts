import type { ToolUseSummary as ToolUse } from "claude-code";
import type { Candidate } from "../candidates/candidates.js";
import { SUMMARY_MODEL, summarizeResult } from "../context/summarize.js";
import type { TurnContext } from "../context/transcript.js";
import type { StepChunk, StepResult } from "../engine/hooks.js";
import type { StepEnv } from "./types.js";

const REFUSED = /^(The user doesn't want to proceed with this tool use|Permission for this tool use was denied|Permission to use .*has been denied|Hook '[^']*' blocked)/s;

/**
 * The answer that reports a bypass action's result, when the previous step took one and it ran.
 *
 * @param env - The step.
 * @param ctx - The turn.
 * @param calls - The turn's tool calls.
 * @yields The text and the stop chunk of the report.
 * @returns The step's result, or undefined when the step goes on to the model.
 */
export async function* finishBypass(env: StepEnv, ctx: TurnContext, calls: ReadonlyArray<ToolUse>) {
  const { io, e, turn } = env;

  if (!turn.bypassId || e.index <= 0) {
    return undefined;
  }

  const id = turn.bypassId;

  turn.bypassId = undefined;

  const done = calls.find((c) => c.tool_use_id === id);

  if (done?.text === undefined || (done.isError && REFUSED.test(done.text))) {
    return undefined;
  }

  const s = await summarizeResult(io, ctx.request, turn.bypassAction ?? done.tool, done.text);

  if (!s.ok) {
    return undefined;
  }

  const usage = { ...s.usage, model: SUMMARY_MODEL };

  yield { kind: "text", index: 0, text: s.text } satisfies StepChunk;

  yield { kind: "stop", stopReason: "end_turn", usage } satisfies StepChunk;

  return { turnId: e.turnId, index: e.index, answer: s.text, toolUses: [], stopReason: "end_turn", usage } satisfies StepResult;
}

/**
 * Takes Jev's pick as the step's tool call: the step streams the call and ends, the next step reports its result.
 *
 * @param env - The step.
 * @param pick - The candidate Jev picked.
 * @yields The tool, input and stop chunks.
 * @returns The step's result.
 */
export function* takePick(env: StepEnv, pick: Candidate) {
  const { ses, e, turn } = env;
  const id = `toolu_jev_${crypto.randomUUID().replaceAll("-", "")}`;

  ses.ownCalls.add(id);

  turn.bypassId = id;
  turn.bypassAction = pick.key;

  yield { kind: "tool", index: 0, id, name: pick.tool } satisfies StepChunk;

  yield { kind: "input", index: 0, json: JSON.stringify(pick.input) } satisfies StepChunk;

  yield { kind: "stop", stopReason: "tool_use", usage: null } satisfies StepChunk;

  return { turnId: e.turnId, index: e.index, answer: "", toolUses: [{ name: pick.tool, input: pick.input }], stopReason: "tool_use", usage: null } satisfies StepResult;
}
