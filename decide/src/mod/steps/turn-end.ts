import { dropEndedAgents } from "../background.js";
import { nextAction } from "../flow.js";
import type { Memory } from "../memory.js";
import { askUser } from "./ask.js";
import { decideOpen } from "./decide.js";
import type { TurnIo } from "./io.js";
import { judge } from "./judge.js";

/**
 * A main-loop turn end: nothing while background work the conversation waits on runs; else the judge's verdict, the
 * action `nextAction` picks for it, and that action (a notification, an own prompt, the question dialog or the
 * decision tiers).
 *
 * @param io - The engine access.
 * @param mem - The mod's memory (`switchedOn` is consumed, `background` pruned).
 * @param e - The turn end: its reason and, for an answer, the final message.
 * @param e.reason - `answer`, `aborted`, `error`, `refusal`, …
 * @param e.answer - The final message ("" for no answer).
 */
export async function endTurn(io: TurnIo, mem: Memory, e: { reason: string; answer: string }) {
  const switchedOn = mem.switchedOn;

  mem.switchedOn = false;

  await io.closePane();

  // WARNING: background work (workflow, subagent, shell, monitor) running means the session waits on it and its notification starts the next turn: this turn end is no stop, so nothing is judged, notified or continued.
  if (e.reason === "answer" && mem.background.size > 0) {
    dropEndedAgents(mem.background, await io.agents());

    if (mem.background.size > 0) {
      io.log(`turn end: ${mem.background.size} background task(s) still running, waiting`);

      return;
    }
  }

  const headless = await io.headless();

  const verdict = e.reason === "answer" ? await judge(io, e.answer) : undefined;

  const action = nextAction({ reason: e.reason, answer: e.answer, verdict, headless, switchedOn, followUps: mem.followUps, handled: mem.handled });

  if (action.kind === "notify") {
    await io.notify(action.text);
  } else if (action.kind === "submit" && !io.aborted()) {
    io.submit(action.text, action.identity);
  } else if (io.aborted()) {
    return;
  } else if (action.kind === "ask") {
    await askUser(io, e.answer, action.identity, action.excerpt);
  } else if (action.kind === "decide") {
    const started = await decideOpen(io, e.answer, action.identity, action.excerpt);

    if (started !== undefined) {
      io.waitForDecider(started.agentId, started.pending);
    }
  }
}
