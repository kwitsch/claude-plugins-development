import { blocks, collapse } from "../text/blocks.js";
import { stripNonProse } from "../text/prose.js";
import { optionFrom, plain, questionText, uniqueOptions } from "./options.js";
import type { OpenQuestion } from "./options.js";

const LIST_ITEM = /^\s*(?:[-*+]|\d{1,2}[.)])\s+(.*\S)\s*$/;

const LEADING_LABEL = /^(?:\*\*|__)([^*_]{1,24}?)(?:\*\*|__)[\s:.)-]*(.*)$|^([A-Za-z0-9]{1,3})[).:]\s+(.*)$/;

const EITHER_OR = /\beither\s+(?!way\b|of\b)([^.!?]{2,160}?),?\s+or\s+([^.!?]{2,160}?)(?:[.:;!?](?:\s|$)|$)/i;

function optionOf(item: string) {
  const m = LEADING_LABEL.exec(item);
  const label = m?.[1] ?? m?.[3];
  const rest = m?.[2] ?? m?.[4];

  return label !== undefined && rest !== undefined && rest.trim() !== "" ? optionFrom(rest, label) : optionFrom(item);
}

const prose = (text: string) => collapse(stripNonProse(text));

const listItems = (block: string) => block.split("\n").flatMap((line) => LIST_ITEM.exec(line)?.[1] ?? []);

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
  const raw = collapse(excerpt);

  if (raw === "") {
    return undefined;
  }

  const ex = prose(excerpt);
  const exact = all.findIndex((b) => collapse(b).includes(raw));
  // WARNING: the prose match is only a fallback: a fallback excerpt (`findQuestions`) has no inline code or URLs, the raw block does, but a mostly-code paragraph strips to a few words that other blocks hold too.
  const at = exact !== -1 || ex === "" ? exact : all.findIndex((b) => prose(b).includes(ex));
  const own = at === -1 ? excerpt : (all[at] ?? excerpt);
  const ownProse = own.split("\n").filter((line) => !LIST_ITEM.test(line)).join(" ");
  const next = at === -1 ? undefined : all[at + 1];

  let list = listItems(own);

  if (list.length === 0 && next !== undefined && next.split("\n").every((line) => LIST_ITEM.test(line))) {
    list = listItems(next);
  }

  let options = uniqueOptions(list.map(optionOf));

  if (options.length < 2) {
    const m = EITHER_OR.exec(plain(ownProse));

    options = m?.[1] === undefined || m[2] === undefined ? [] : uniqueOptions([optionFrom(m[1]), optionFrom(m[2])]);
  }

  const question = questionText(ownProse);

  if (options.length < 2 || question === "") {
    return undefined;
  }

  return { id: "q1", question, options: options.slice(0, 4) } satisfies OpenQuestion;
}
