import { TASK_MAX } from "../judge/excerpt.js";
import { optionText } from "../questions/options.js";
import type { OpenQuestion } from "../questions/options.js";
import { cut } from "../text/chars.js";
import { isRecord, JSON_ARRAY, parseJson } from "../text/json.js";
import { EXCERPT_MAX } from "./context.js";
import type { Decision } from "./context.js";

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
    questions: questions.map((q) => ({ id: q.id, question: q.question, options: q.options.map(optionText) })),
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
