import { paragraphs, stripBlocks } from "./blocks.js";

const INLINE_CODE = /(`+).*?\1/g;

// WARNING: ends before trailing ) ] ? . , ! like a GFM autolink, so the `)?` after a markdown link keeps its `?`; a `?` inside (a query string) stays in.
const URL_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/\S*[^\s)\]?.,!]/gi;

const AUTOLINK = /<[^<>\s]*:\/\/[^<>\s]*>/g;

// WARNING: only closing emphasis (* _ ~) may sit between the `?` and the whitespace: **Proceed?** counts, (why?) and "why?" do not.
const QUESTION = /\?[*_~]*(\s|$)/;

/**
 * Removes what is not prose: fenced code blocks (``` and ~~~, an unclosed fence runs to the end), inline code spans,
 * whole `>` quote lines, URLs and autolinks. Each removed part becomes a space (a removed line a line holding one
 * space), so words and paragraph breaks around it survive.
 *
 * @param answer - The assistant's final message.
 * @returns The prose of the answer.
 */
export function stripNonProse(answer: string) {
  return stripBlocks(answer)
    .map((line) => line.replaceAll(INLINE_CODE, " "))
    .join("\n")
    .replaceAll(URL_PATTERN, " ")
    .replaceAll(AUTOLINK, " ");
}

/**
 * The question test of both modes: every prose paragraph holding a `?` followed by whitespace or the end, whitespace
 * collapsed, joined with " / ". The result is also the identity of "the same question" for the repeat guard.
 *
 * @param answer - The assistant's final message.
 * @returns The question text, or "" when the answer contains no question.
 */
export function findQuestions(answer: string) {
  return paragraphs(stripNonProse(answer))
    .filter((p) => QUESTION.test(p))
    .join(" / ");
}

/**
 * The last prose paragraph of an answer, for the no-question notification.
 *
 * @param answer - The assistant's final message.
 * @returns That paragraph with whitespace collapsed, or "".
 */
export function lastParagraph(answer: string) {
  return paragraphs(stripNonProse(answer)).at(-1) ?? "";
}

/**
 * The last paragraph of an answer for a notification: fenced code and quote lines removed, inline code (without its
 * backticks) and URLs kept.
 *
 * @param answer - The assistant's final message.
 * @returns That paragraph with whitespace collapsed, or "".
 */
export function noticeParagraph(answer: string) {
  return (paragraphs(stripBlocks(answer).join("\n")).at(-1) ?? "").replaceAll("`", "");
}

/**
 * The identity of an answer for the repeat guard: every paragraph outside fenced code, whitespace collapsed, inline
 * code and URLs kept, joined with " / ".
 *
 * @param text - An answer or an excerpt.
 * @returns The text, or "".
 */
export function identityOf(text: string) {
  return paragraphs(stripBlocks(text).join("\n")).join(" / ");
}
