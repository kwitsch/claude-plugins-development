import { optionText } from "../questions/options.js";
import type { OpenQuestion } from "../questions/options.js";
import { isRecord, JSON_OBJECT, parseJson } from "../text/json.js";
import { answerByKey, decisionContext, optionKey } from "./context.js";
import type { Decision } from "./context.js";

const listing = (questions: ReadonlyArray<OpenQuestion>) => questions.map((q) => `${q.id}: ${q.question}\n${q.options.map((o, i) => `  ${optionKey(i)}: ${optionText(o)}`).join("\n")}`).join("\n\n");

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
    decisionContext(task, excerpt),
    `QUESTIONS:\n${listing(questions)}`,
    "Reply with JSON only, no prose and no code fence: {\"answers\":[{\"id\":\"<question id>\",\"option\":\"<option key such as o1>\"}]}, one entry per question.",
  ].join("\n\n");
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
    const answer = answerByKey(q, picked.get(q.id));

    return answer === undefined ? undefined : ({ question: q.question, answer, by: "advisor model" } satisfies Decision);
  });
}
