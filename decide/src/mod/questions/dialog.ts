import { isRecord } from "../text/json.js";
import { optionText } from "./options.js";
import type { OpenQuestion } from "./options.js";

/** The `header` chip of every question (AskUserQuestion allows 12 characters). */
export const HEADER = "Decision";

const MD_PATH = /(?:^|[\s`'"(<[])(\/[^\s`'"()<>[\]]+?\.md)(?=$|[\s`'"),.:;!?>\]])/gim;

/**
 * The input of AskUserQuestion for the questions (1 to 4; one chip `HEADER`, single choice; the dialog adds a
 * free-text answer itself).
 *
 * @param questions - The open questions.
 * @returns The tool input.
 */
export function askInput(questions: ReadonlyArray<OpenQuestion>) {
  return {
    questions: questions.slice(0, 4).map((q) => ({ question: q.question, header: HEADER, multiSelect: false, options: q.options.map((o) => ({ label: o.label, description: o.text })) })),
  };
}

/**
 * The user's answers from AskUserQuestion's result (`answers` keyed by the question text): an option label becomes
 * its option text, anything else is the user's own words.
 *
 * @param questions - The asked questions.
 * @param result - The `result` of the `$.agent.call`.
 * @returns One answer per question, or undefined when the result holds no answer at all.
 */
export function readAnswers(questions: ReadonlyArray<OpenQuestion>, result: unknown) {
  const answers = isRecord(result) ? result["answers"] : undefined;

  if (!isRecord(answers)) {
    return undefined;
  }

  const out = questions.flatMap((q) => {
    const a = answers[q.question];

    if (typeof a !== "string" || a.trim() === "") {
      return [];
    }

    const picked = q.options.find((o) => o.label === a.trim());

    return [{ question: q.question, answer: picked === undefined ? a.trim() : optionText(picked) }];
  });

  return out.length === 0 ? undefined : out;
}

/**
 * The absolute `.md` paths named in a text (candidates for the side pane beside the dialog).
 *
 * @param text - The text.
 * @returns The paths in order, without duplicates and without a `..` segment.
 */
export function mdPaths(text: string) {
  return [...new Set([...text.matchAll(MD_PATH)].flatMap((m) => m[1] ?? []))].filter((p) => !p.split("/").includes(".."));
}
