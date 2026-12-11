import { advisorDecisions, advisorPrompt } from "../decisions/advisor.js";
import type { Decision } from "../decisions/context.js";
import { deciderDecisions, deciderPrompt } from "../decisions/decider.js";
import { choiceRequest, jevDecisions } from "../decisions/jev.js";
import { CONTINUE_PROMPT, decisionsPrompt } from "../prompts.js";
import type { Pending } from "../memory.js";
import type { OpenQuestion } from "../questions/options.js";
import { cut } from "../text/chars.js";
import { questionsFor } from "./ask.js";
import type { Io } from "./io.js";

function finishDecisions(io: Io, decided: ReadonlyArray<Decision>, identity: string) {
  for (const d of decided) {
    io.log(`decided by ${d.by}: ${cut(d.answer, 80)}`);
  }

  io.submit(decided.length === 0 ? CONTINUE_PROMPT : decisionsPrompt(decided), identity);
}

/**
 * Headless on: decides the open questions, tier by tier (jev, then the advisor model, then the `decide:decider`
 * agent), and submits the decisions. No questions: the continue prompt.
 *
 * @param io - The engine access.
 * @param answer - The assistant's final message.
 * @param identity - The repeat guard's identity of the open point.
 * @param excerpt - The located paragraph.
 * @returns The started decider agent and what it waits on, when tier 2 runs (its answer arrives later).
 */
export async function decideOpen(io: Io, answer: string, identity: string, excerpt: string) {
  const questions = await questionsFor(io, answer, excerpt);

  if (questions === undefined) {
    if (!io.aborted()) {
      io.submit(CONTINUE_PROMPT, identity);
    }

    return undefined;
  }

  const task = await io.task();

  const decided: Array<Decision> = [];
  let open: ReadonlyArray<OpenQuestion> = questions;

  const take = (ds: ReadonlyArray<Decision | undefined>) => {
    decided.push(...ds.flatMap((d) => d ?? []));

    open = open.filter((_, i) => ds[i] === undefined);
  };

  take(jevDecisions(await io.jev(choiceRequest(task, excerpt, open), open.map(() => "choice")), open));

  const advisor = open.length === 0 ? undefined : await io.advisorModel();

  if (advisor !== undefined) {
    take(advisorDecisions((await io.complete(advisor, advisorPrompt(task, excerpt, open))) ?? "", open));
  }

  if (io.aborted()) {
    return undefined;
  }

  const agentId = open.length === 0 ? undefined : await io.spawn(deciderPrompt(task, excerpt, open));

  if (agentId === undefined) {
    finishDecisions(io, decided, identity);

    return undefined;
  }

  return { agentId, pending: { questions: open, decided, identity } satisfies Pending };
}

/**
 * The decider agent's answer arrived: its decisions join the earlier tiers' and go back as the next prompt.
 *
 * @param io - The engine access.
 * @param p - What the agent was started for.
 * @param text - The agent's final answer.
 */
export function deciderAnswered(io: Io, p: Pending, text: string) {
  finishDecisions(io, [...p.decided, ...deciderDecisions(text, p.questions).flatMap((d) => d ?? [])], p.identity);
}
