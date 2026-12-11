// oxlint-disable landmines/max-exports-per-module -- the turn-end steps over the engine access (judge, ask, decide), which the mod and the tests import from this one module
import { advisorDecisions, advisorPrompt, choiceRequest, deciderDecisions, deciderPrompt, jevDecisions } from "./decisions.js";
import type { Decision } from "./decisions.js";
import { answersPrompt, askInput, CONTINUE_PROMPT, decisionsPrompt, deterministicQuestion, extractionPrompt, mdPaths, parseExtraction, readAnswers } from "./questions.js";
import type { OpenQuestion } from "./questions.js";
import { cut, notice, OPEN_QUESTION_NOTICE } from "./turn-end.js";
import { checkRequest, clipAnswer, locatedParagraph, readVerdict, verdictRequest } from "./verdict.js";
import type { JevAnswer, JevInput } from "./verdict.js";

/** The small model that turns an open paragraph into questions when no options can be read from it. */
export const EXTRACT_MODEL = "haiku";

/**
 * What the turn-end steps need from the engine; register.ts builds it over `$` for one hook call (the engine does
 * not let `$` itself leave register.ts). Every member fails soft: a failure is `undefined`/`false`, never a throw,
 * except `ask`, whose rejection is the user's refusal.
 */
export type Io = {
  log(text: string): void;
  task(): Promise<string>;
  jev(input: JevInput, types: ReadonlyArray<JevAnswer["type"]>): Promise<ReadonlyArray<JevAnswer> | undefined>;
  complete(model: string, prompt: string): Promise<string | undefined>;
  advisorModel(): Promise<string | undefined>;
  notify(text: string): Promise<void>;
  submit(text: string, identity: string): void;
  ask(input: ReturnType<typeof askInput>): Promise<{ result?: unknown; deny?: string }>;
  spawn(prompt: string): Promise<string | undefined>;
  openPane(path: string): Promise<boolean>;
  closePane(): Promise<void>;
  aborted(): boolean;
};

/**
 * Judges a final answer: the verdict request, the paragraph check when a paragraph was located, the regex fallback
 * when jev gives nothing usable.
 *
 * @param io - The engine access.
 * @param answer - The assistant's final message.
 * @returns The verdict.
 */
export async function judge(io: Io, answer: string) {
  const req = verdictRequest(await io.task(), answer);

  const answers = await io.jev(req.input, ["choice", "choice"]);

  const located = answers === undefined ? undefined : locatedParagraph(answers, req.paragraphs);

  const check = located === undefined ? undefined : await io.jev(checkRequest(located), ["noul"]);

  const first = check?.[0];
  const noul = first?.type === "noul" ? first.noul : undefined;
  const v = readVerdict(answers, req.paragraphs, noul, answer);
  const st = answers?.[0];
  const judged = st?.type === "choice" ? `: state ${st.choice} ${(st.probabilities[st.choice] ?? 0).toFixed(2)}, paragraph ${located === undefined ? "none" : "located"}, check ${noul?.toFixed(2) ?? "-"}` : "";

  io.log(`verdict ${v.state} (${v.source})${judged}`);

  return v;
}

/**
 * The open questions of a located paragraph: read without a model when it lists its options, else one extraction
 * by `EXTRACT_MODEL`, tried twice.
 *
 * @param io - The engine access.
 * @param answer - The assistant's final message.
 * @param excerpt - The located paragraph.
 * @returns 1 to 4 questions, or undefined.
 */
export async function questionsFor(io: Io, answer: string, excerpt: string) {
  const own = deterministicQuestion(answer, excerpt);

  if (own !== undefined) {
    return [own];
  }

  const prompt = extractionPrompt(excerpt, clipAnswer(answer));

  for (let i = 0; i < 2; i++) {
    const parsed = parseExtraction((await io.complete(EXTRACT_MODEL, prompt)) ?? "");

    if (parsed !== undefined) {
      return parsed;
    }
  }

  io.log("no options found for the open question");

  return undefined;
}

/**
 * Headless off: puts the open questions to the user in one AskUserQuestion dialog, with a named markdown file in the
 * side pane while it is open, and submits the answers as the next prompt. No questions, a refusal or no answer:
 * the open-question notification instead.
 *
 * @param io - The engine access.
 * @param answer - The assistant's final message.
 * @param identity - The repeat guard's identity of the open point.
 * @param excerpt - The located paragraph.
 */
export async function askUser(io: Io, answer: string, identity: string, excerpt: string) {
  const questions = await questionsFor(io, answer, excerpt);

  if (questions === undefined) {
    await io.notify(notice(OPEN_QUESTION_NOTICE, identity));

    return;
  }

  for (const path of new Set([...mdPaths(excerpt), ...mdPaths(answer)])) {
    if (await io.openPane(path)) {
      break;
    }
  }

  let rows: ReturnType<typeof readAnswers>;

  try {
    const r = await io.ask(askInput(questions));

    rows = r.deny === undefined ? readAnswers(questions, r.result) : undefined;

    if (r.deny !== undefined) {
      io.log(`the question was not asked: ${cut(r.deny, 200)}`);
    }
  } catch (error) {
    io.log(`the question was not answered: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await io.closePane();
  }

  if (rows === undefined) {
    await io.notify(notice(OPEN_QUESTION_NOTICE, identity));
  } else if (!io.aborted()) {
    io.submit(answersPrompt(rows), identity);
  }
}

/**
 * Hands decisions back: the decisions prompt, or the continue prompt when nothing was decided.
 *
 * @param io - The engine access.
 * @param decided - The decisions.
 * @param identity - The repeat guard's identity of the open point.
 */
export function finishDecisions(io: Io, decided: ReadonlyArray<Decision>, identity: string) {
  for (const d of decided) {
    io.log(`decided by ${d.by}: ${cut(d.answer, 80)}`);
  }

  io.submit(decided.length === 0 ? CONTINUE_PROMPT : decisionsPrompt(decided), identity);
}

/** A decider agent decide waits for: the questions it got and what the earlier tiers decided. */
export type Pending = { questions: ReadonlyArray<OpenQuestion>; decided: Array<Decision>; identity: string };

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
