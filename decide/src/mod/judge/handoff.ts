import { blocks, stripBlocks } from "../text/blocks.js";
import type { Verdict } from "./verdict.js";

/**
 * The words a skill starts its decision hand-off with in headless mode. A hand-off is a contract between a skill and
 * decide, not prose to interpret: taskflow's review hand-offs (a findings report, then the question and its options)
 * read as a finished report to the judge and were taken for `done`.
 */
export const HANDOFF_MARKER = "Decision needed:";

const WORDS = HANDOFF_MARKER.slice(0, -1);

// WARNING: tolerates the renderings a model gives the marker (heading, list bullet, emphasis around the words or the colon), not other words or a marker mid-paragraph; case-sensitive.
const MARKED = new RegExp(String.raw`^[#>\-*_\s]*${WORDS}[*_]*:`);

const LIST_ONLY = /^(?:\s*(?:[-*+]|\d{1,2}[.)])\s+\S.*(?:\n|$))+$/;

/**
 * The verdict of a final answer that carries a decision hand-off: its last block starts with `HANDOFF_MARKER`, or is
 * the options list directly after a block that does. The excerpt is the question with its options. No model is asked.
 *
 * @param answer - The assistant's final message.
 * @returns An `open_decision` verdict (`source: "marker"`), or undefined when the answer does not end in a hand-off.
 */
export function handoffVerdict(answer: string) {
  const all = blocks(stripBlocks(answer).join("\n"));
  const last = all.at(-1);
  const before = all.at(-2);

  const excerpt = last !== undefined && MARKED.test(last) ? last : last !== undefined && before !== undefined && LIST_ONLY.test(last) && MARKED.test(before) ? `${before}\n${last}` : undefined;

  return excerpt === undefined ? undefined : ({ state: "open_decision", excerpt, source: "marker" } satisfies Verdict);
}
