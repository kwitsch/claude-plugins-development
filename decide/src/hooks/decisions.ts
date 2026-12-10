// oxlint-disable landmines/max-exports-per-module -- the three decision tiers of headless mode (jev, the advisor model, the decider agent): their requests, thresholds and strict parsers, which the mod and the tests import from this one module
import type { OpenQuestion } from "./questions.js";
import { cut } from "./turn-end.js";
import { isRecord, JEV_TIMEOUT_S, topOf } from "./verdict.js";
import type { JevAnswer, JevInput } from "./verdict.js";

/** Tier 0 takes jev's pick only at or above this top probability. */
export const DECIDE_TOP = 0.8;

/** Tier 0 takes jev's pick only when its lead over the runner-up is at least this. */
export const DECIDE_MARGIN = 0.5;

/** One decision: the question, the answer handed back, and who decided. */
export type Decision = { question: string; answer: string; by: string };

const TASK_MAX = 1500;

const EXCERPT_MAX = 3000;

const optionKey = (i: number) => `o${i + 1}`;

const answerOf = (q: OpenQuestion, i: number) => {
  const o = q.options[i];

  return o === undefined ? undefined : `${o.label}: ${o.text}`;
};

const context = (task: string, excerpt: string) => `USER TASK:\n${cut(task === "" ? "(unknown)" : task, TASK_MAX)}\n\nTHE OPEN POINT IN THE ASSISTANT'S LAST ANSWER:\n${cut(excerpt, EXCERPT_MAX)}`;

/**
 * Tier 0: one jev-api request with a `choice` question per open question, the options as criteria (`o1` … `o4`).
 *
 * @param task - The user's task.
 * @param excerpt - The located paragraph.
 * @param questions - The open questions.
 * @returns The tool input (without `tool`).
 */
export function choiceRequest(task: string, excerpt: string, questions: ReadonlyArray<OpenQuestion>) {
  return {
    state: context(task, excerpt),
    timeout: JEV_TIMEOUT_S,
    overflow: "error",
    questions: questions.map((q) => ({
      type: "choice" as const,
      instructions: `${q.question} Pick the option that best fits the user's task; prefer the safe, reversible option when the context names a risk.`,
      criteria: Object.fromEntries(q.options.map((o, i) => [optionKey(i), `${o.label}: ${o.text}`] as const)),
    })),
  } satisfies JevInput;
}

/**
 * Tier 0's decisions: a question is decided only when jev's choice is an offered option with a top probability of at
 * least `DECIDE_TOP` and a margin of at least `DECIDE_MARGIN`.
 *
 * @param answers - The parsed choice answers, one per question (undefined when the request failed).
 * @param questions - The open questions.
 * @returns Per question the decision, or undefined (escalate).
 */
export function jevDecisions(answers: ReadonlyArray<JevAnswer> | undefined, questions: ReadonlyArray<OpenQuestion>) {
  return questions.map((q, i) => {
    const a = answers?.[i];

    if (a?.type !== "choice") {
      return undefined;
    }

    const { top, margin } = topOf(a);
    const idx = q.options.findIndex((_, k) => optionKey(k) === a.choice);
    const answer = idx === -1 ? undefined : answerOf(q, idx);

    return answer === undefined || top < DECIDE_TOP || margin < DECIDE_MARGIN ? undefined : ({ question: q.question, answer, by: "jev" } satisfies Decision);
  });
}

const listing = (questions: ReadonlyArray<OpenQuestion>) => questions.map((q) => `${q.id}: ${q.question}\n${q.options.map((o, i) => `  ${optionKey(i)}: ${o.label}: ${o.text}`).join("\n")}`).join("\n\n");

/**
 * Tier 1: the prompt for the advisor model (`$.model.complete`), which sees only what decide passes.
 *
 * @param task - The user's task.
 * @param excerpt - The located paragraph.
 * @param questions - The questions tier 0 left open.
 * @returns The prompt text.
 */
export function advisorPrompt(task: string, excerpt: string, questions: ReadonlyArray<OpenQuestion>) {
  return [
    "You decide open questions in place of a user who is not available, so that an assistant can finish the user's task. Per question pick the option that best serves the task; between equally good options take the one that keeps the scope smallest and is reversible. Never invent requirements.",
    context(task, excerpt),
    `QUESTIONS:\n${listing(questions)}`,
    "Reply with JSON only, no prose and no code fence: {\"answers\":[{\"id\":\"<question id>\",\"option\":\"<option key such as o1>\"}]}, one entry per question.",
  ].join("\n\n");
}

const JSON_OBJECT = /\{[\s\S]*\}/;

const JSON_ARRAY = /\[[\s\S]*\]/;

function parseJson(text: string, shape: RegExp) {
  try {
    const raw: unknown = JSON.parse(shape.exec(text)?.[0] ?? "");

    return raw;
  } catch {
    return undefined;
  }
}

/**
 * Tier 1's decisions: the advisor model's JSON reply; an entry counts only for an asked id and an offered option key.
 *
 * @param text - The model's reply.
 * @param questions - The asked questions.
 * @returns Per question the decision, or undefined.
 */
export function advisorDecisions(text: string, questions: ReadonlyArray<OpenQuestion>) {
  const raw = parseJson(text, JSON_OBJECT);
  const list = isRecord(raw) && Array.isArray(raw["answers"]) ? raw["answers"] : [];
  const picked = new Map(list.flatMap((a) => (isRecord(a) && typeof a["id"] === "string" && typeof a["option"] === "string" ? [[a["id"], a["option"]] as const] : [])));

  return questions.map((q) => {
    const key = picked.get(q.id);
    const idx = q.options.findIndex((_, k) => optionKey(k) === key);
    const answer = idx === -1 ? undefined : answerOf(q, idx);

    return answer === undefined ? undefined : ({ question: q.question, answer, by: "advisor model" } satisfies Decision);
  });
}

/**
 * Tier 2: the prompt of the `decide:decider` agent, the JSON object its definition describes.
 *
 * @param task - The user's task.
 * @param excerpt - The located paragraph.
 * @param questions - The questions tiers 0 and 1 left open.
 * @returns The prompt text.
 */
export function deciderPrompt(task: string, excerpt: string, questions: ReadonlyArray<OpenQuestion>) {
  return JSON.stringify({
    content: [`User task: ${cut(task === "" ? "(unknown)" : task, TASK_MAX)}`, `Open point in the assistant's last answer: ${cut(excerpt, EXCERPT_MAX)}`],
    questions: questions.map((q) => ({ id: q.id, question: q.question, options: q.options.map((o) => `${o.label}: ${o.text}`) })),
  });
}

/**
 * Tier 2's decisions: the decider's JSON array `[{ id, answer, reason }]`; an answer that is an option's text verbatim
 * or free text both count (the agent may answer in free text when no option fits).
 *
 * @param text - The agent's final answer.
 * @param questions - The asked questions.
 * @returns Per question the decision, or undefined.
 */
export function deciderDecisions(text: string, questions: ReadonlyArray<OpenQuestion>) {
  const raw = parseJson(text, JSON_ARRAY);
  const list = Array.isArray(raw) ? raw : [];
  const picked = new Map(list.flatMap((a) => (isRecord(a) && typeof a["id"] === "string" && typeof a["answer"] === "string" && a["answer"].trim() !== "" ? [[a["id"], a["answer"].trim()] as const] : [])));

  return questions.map((q) => {
    const answer = picked.get(q.id);

    return answer === undefined ? undefined : ({ question: q.question, answer: cut(answer, 500), by: "decider agent" } satisfies Decision);
  });
}
