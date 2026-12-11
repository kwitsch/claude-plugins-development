import { collapse } from "../text/blocks.js";
import { cut } from "../text/chars.js";

/** One option of an open question: a short label (AskUserQuestion's chip) and the full text. */
type Option = { label: string; text: string };

/** One open question of a final answer, with 2 to 4 options. */
export type OpenQuestion = { id: string; question: string; options: ReadonlyArray<Option> };

const QUESTION_MAX = 300;

const OPTION_MAX = 200;

const LABEL_WORDS = 5;

const LABEL_MAX = 40;

/**
 * An option as the prompts and the deciders read it.
 *
 * @param o - The option.
 * @returns `label: text`.
 */
export const optionText = (o: Option) => `${o.label}: ${o.text}`;

/**
 * A text without markdown emphasis and code marks, whitespace collapsed.
 *
 * @param text - The text.
 * @returns The plain text.
 */
export const plain = (text: string) => collapse(text.replaceAll(/[*_`]/g, ""));

const labelOf = (text: string) => cut(plain(text).split(" ").slice(0, LABEL_WORDS).join(" "), LABEL_MAX);

/**
 * An option from its text: the label given, else the first five words of the text.
 *
 * @param text - The option's text.
 * @param label - Its own label (a bold or `A)` lead), when it has one.
 * @returns The option, its text plain and cut.
 */
export const optionFrom = (text: string, label?: string) => ({ label: label === undefined ? labelOf(text) : plain(label), text: cut(plain(text), OPTION_MAX) }) satisfies Option;

/**
 * A question's text: plain and cut.
 *
 * @param text - The question.
 * @returns The question text, "" for an empty one.
 */
export const questionText = (text: string) => cut(plain(text), QUESTION_MAX);

/**
 * The options without an empty label or a repeated text (ignoring case); a repeated label gets a ` (n)` suffix.
 *
 * @param options - The options, in order.
 * @returns The distinct options.
 */
export function uniqueOptions(options: ReadonlyArray<Option>) {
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
