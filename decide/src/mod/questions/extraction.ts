import { isRecord, JSON_OBJECT, parseJson } from "../text/json.js";
import { optionFrom, questionText, uniqueOptions } from "./options.js";
import type { OpenQuestion } from "./options.js";

/**
 * The extraction prompt for a small model, used when `deterministicQuestion` finds no options.
 *
 * @param excerpt - The located paragraph.
 * @param answer - The clipped final answer, for context.
 * @returns The prompt text.
 */
export function extractionPrompt(excerpt: string, answer: string) {
  return [
    "Extract the open questions or decisions that an assistant's message leaves to the user.",
    "Reply with JSON only, no prose and no code fence: {\"questions\":[{\"question\":\"<the question as one sentence>\",\"options\":[\"<option>\",\"<option>\"]}]}.",
    "Give 1 to 4 questions, each with 2 to 4 distinct options taken from the message; for a request for approval or go-ahead use the options the message implies (for example go ahead and do not).",
    `THE PARAGRAPH THAT HOLDS THE OPEN POINT:\n${excerpt}`,
    `THE WHOLE MESSAGE:\n${answer}`,
  ].join("\n\n");
}

/**
 * Parses the extraction model's reply strictly: a JSON object `{ questions }` with 1 to 4 questions of a non-empty
 * `question` and 2 to 4 distinct non-empty string `options`; anything else is no answer.
 *
 * @param text - The model's reply.
 * @returns The questions, or undefined.
 */
export function parseExtraction(text: string) {
  const raw = parseJson(text, JSON_OBJECT);
  const list = isRecord(raw) ? raw["questions"] : undefined;

  if (!Array.isArray(list) || list.length < 1 || list.length > 4) {
    return undefined;
  }

  const out: Array<OpenQuestion> = [];

  for (const [i, q] of list.entries()) {
    const question = isRecord(q) && typeof q["question"] === "string" ? questionText(q["question"]) : "";
    const opts = isRecord(q) && Array.isArray(q["options"]) ? q["options"] : [];
    const options = uniqueOptions(opts.flatMap((o) => (typeof o === "string" && o.trim() !== "" ? [optionFrom(o)] : [])));

    if (question === "" || options.length < 2 || options.length > 4 || options.length !== opts.length) {
      return undefined;
    }

    out.push({ id: `q${i + 1}`, question, options });
  }

  return new Set(out.map((q) => q.question)).size === out.length ? out : undefined;
}
