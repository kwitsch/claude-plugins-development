// oxlint-disable landmines/max-exports-per-module -- the question contract: extraction, the AskUserQuestion input and the prompts that carry answers and decisions back, which the mod and the tests import from this one module
import { cut } from "./turn-end.js";
import { isRecord } from "./verdict.js";

/** One option of an open question: a short label (AskUserQuestion's chip) and the full text. */
export type Option = { label: string; text: string };

/** One open question of a final answer, with 2 to 4 options. */
export type OpenQuestion = { id: string; question: string; options: ReadonlyArray<Option> };

/** The `header` chip of every question (AskUserQuestion allows 12 characters). */
export const HEADER = "Decision";

const QUESTION_MAX = 300;

const OPTION_MAX = 200;

const LABEL_WORDS = 5;

const LABEL_MAX = 40;

const LIST_ITEM = /^\s*(?:[-*+]|\d{1,2}[.)])\s+(.*\S)\s*$/;

const LEADING_LABEL = /^(?:\*\*|__)([^*_]{1,24}?)(?:\*\*|__)[\s:.)-]*(.*)$|^([A-Za-z0-9]{1,3})[).:]\s+(.*)$/;

const EITHER_OR = /\beither\s+(?!way\b|of\b)([^.!?]{2,160}?),?\s+or\s+([^.!?]{2,160}?)(?:[.:;!?](?:\s|$)|$)/i;

const MD_PATH = /(?:^|[\s`'"(<[])(\/[^\s`'"()<>[\]]+?\.md)(?=$|[\s`'"),.:;!?>\]])/gim;

const blocks = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== "");

const collapse = (text: string) => text.replaceAll(/\s+/g, " ").trim();

const plain = (text: string) => collapse(text.replaceAll(/[*_`]/g, ""));

function labelOf(text: string) {
  const words = plain(text).split(" ").slice(0, LABEL_WORDS).join(" ");

  return cut(words, LABEL_MAX);
}

function optionOf(item: string) {
  const m = LEADING_LABEL.exec(item);
  const label = m?.[1] ?? m?.[3];
  const rest = m?.[2] ?? m?.[4];

  if (label !== undefined && rest !== undefined && rest.trim() !== "") {
    return { label: plain(label), text: cut(plain(rest), OPTION_MAX) } satisfies Option;
  }

  return { label: labelOf(item), text: cut(plain(item), OPTION_MAX) } satisfies Option;
}

const listItems = (block: string) => block.split("\n").flatMap((line) => LIST_ITEM.exec(line)?.[1] ?? []);

function unique(options: ReadonlyArray<Option>) {
  const texts = new Set<string>();
  const labels = new Set<string>();
  const out: Array<Option> = [];

  for (const o of options) {
    const key = o.text.toLowerCase();

    if (o.label === "" || texts.has(key)) {
      continue;
    }

    texts.add(key);

    let label = o.label;

    for (let n = 2; labels.has(label.toLowerCase()); n += 1) {
      label = `${cut(o.label, LABEL_MAX - 4)} (${n})`;
    }

    labels.add(label.toLowerCase());

    out.push({ label, text: o.text });
  }

  return out;
}

/**
 * The open question the located paragraph holds, built without a model: its prose is the question; the options are
 * the list items in the paragraph or, when it has none, in the list that follows it; else an inline "either X or Y".
 *
 * @param answer - The assistant's final message.
 * @param excerpt - The paragraph the judge located.
 * @returns One question with 2 to 4 options, or undefined.
 */
export function deterministicQuestion(answer: string, excerpt: string) {
  const all = blocks(answer);
  const at = all.findIndex((b) => collapse(b) === collapse(excerpt) || collapse(b).includes(collapse(excerpt)));
  const own = at === -1 ? excerpt : (all[at] ?? excerpt);
  const prose = own.split("\n").filter((line) => !LIST_ITEM.test(line)).join(" ");
  const next = at === -1 ? undefined : all[at + 1];

  let list = listItems(own);

  if (list.length === 0 && next !== undefined && next.split("\n").every((line) => LIST_ITEM.test(line))) {
    list = listItems(next);
  }

  let options = unique(list.map(optionOf));

  if (options.length < 2) {
    const m = EITHER_OR.exec(plain(prose));

    options = m?.[1] === undefined || m[2] === undefined ? [] : unique([m[1], m[2]].map((t) => ({ label: labelOf(t), text: cut(t, OPTION_MAX) })));
  }

  if (options.length < 2 || plain(prose) === "") {
    return undefined;
  }

  return { id: "q1", question: cut(plain(prose), QUESTION_MAX), options: options.slice(0, 4) } satisfies OpenQuestion;
}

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

const JSON_OBJECT = /\{[\s\S]*\}/;

/**
 * Parses the extraction model's reply strictly: a JSON object `{ questions }` with 1 to 4 questions of a non-empty
 * `question` and 2 to 4 distinct non-empty string `options`; anything else is no answer.
 *
 * @param text - The model's reply.
 * @returns The questions, or undefined.
 */
export function parseExtraction(text: string) {
  let raw: unknown;

  try {
    raw = JSON.parse(JSON_OBJECT.exec(text)?.[0] ?? "");
  } catch {
    return undefined;
  }

  const list = isRecord(raw) ? raw["questions"] : undefined;

  if (!Array.isArray(list) || list.length < 1 || list.length > 4) {
    return undefined;
  }

  const out: Array<OpenQuestion> = [];

  for (const [i, q] of list.entries()) {
    const question = isRecord(q) && typeof q["question"] === "string" ? plain(q["question"]) : "";
    const opts = isRecord(q) && Array.isArray(q["options"]) ? q["options"] : [];
    const options = unique(opts.flatMap((o) => (typeof o === "string" && o.trim() !== "" ? [{ label: labelOf(o), text: cut(plain(o), OPTION_MAX) }] : [])));

    if (question === "" || options.length < 2 || options.length > 4 || options.length !== opts.length) {
      return undefined;
    }

    out.push({ id: `q${i + 1}`, question: cut(question, QUESTION_MAX), options });
  }

  return new Set(out.map((q) => q.question)).size === out.length ? out : undefined;
}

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

    return [{ question: q.question, answer: picked === undefined ? a.trim() : `${picked.label}: ${picked.text}` }];
  });

  return out.length === 0 ? undefined : out;
}

/** Absolute `.md` paths named in a text, in order, without duplicates. */
export function mdPaths(text: string) {
  return [...new Set([...text.matchAll(MD_PATH)].flatMap((m) => m[1] ?? []))].filter((p) => !p.split("/").includes(".."));
}

const lines = (rows: ReadonlyArray<{ question: string; answer: string; by?: string }>) => rows.map((r) => `- ${r.question}\n  -> ${r.answer}${r.by === undefined ? "" : ` (decided by ${r.by})`}`).join("\n");

/** The opening of the prompt that hands the user's answers back. */
export const ANSWERS_HEAD = "The user answered the open points of your last answer:";

/** The close of the prompt that hands the user's answers back. */
export const ANSWERS_TAIL = "Continue the task with these answers.";

/** The opening of the prompt that hands the decisions of headless mode back. */
export const DECISIONS_HEAD = "decide's headless mode is on and the user is not available. The open points of your last answer were decided for the user:";

/** The close of the prompt that hands the decisions of headless mode back. */
export const DECISIONS_TAIL = "Continue the task with these decisions until the whole task is done. Do not hand a decision, a stop or a choice back to the user.";

/**
 * The prompt with the user's answers.
 *
 * @param rows - One row per answered question.
 * @returns The prompt text.
 */
export const answersPrompt = (rows: ReadonlyArray<{ question: string; answer: string }>) => `${ANSWERS_HEAD}\n\n${lines(rows)}\n\n${ANSWERS_TAIL}`;

/**
 * The prompt with headless mode's decisions.
 *
 * @param rows - One row per decided question, naming who decided.
 * @returns The prompt text.
 */
export const decisionsPrompt = (rows: ReadonlyArray<{ question: string; answer: string; by: string }>) => `${DECISIONS_HEAD}\n\n${lines(rows)}\n\n${DECISIONS_TAIL}`;

/**
 * The prompt that sends a headless run on after an early stop, a block or an open point no tier could decide.
 */
export const CONTINUE_PROMPT = "decide's headless mode is on and the user is not available. Your last answer ended before the whole task was done. Do not hand it back: decide what is open yourself with the option that best fits the task (the safe, reversible one where a risk is named), investigate with tests or sub-agents where evidence is missing, and continue until the whole task is done. Only when what stops you is a permission refusal or an access that just the user can grant, repeat your last answer word for word, which ends the run with a notice to the user.";
