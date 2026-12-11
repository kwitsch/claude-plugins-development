import { blocks, stripBlocks } from "../text/blocks.js";
import type { Verdict } from "./verdict.js";

/**
 * The line a skill starts its decision hand-off with in headless mode. A hand-off is a contract between a skill and
 * decide, not prose to interpret: taskflow's review hand-offs (a findings report, then the question and its options)
 * read as a finished report to the judge and were taken for `done`.
 */
export const HANDOFF_MARKER = "Decision needed:";

const MARKED = /^(?:\*\*|__)?Decision needed:/i;

/**
 * The verdict of a final answer that carries a decision hand-off: its last block (the paragraph with the options
 * list directly after it) starting with `HANDOFF_MARKER`, optionally in bold. No model is asked.
 *
 * @param answer - The assistant's final message.
 * @returns An `open_decision` verdict with that block as the excerpt, or undefined without a marked block.
 */
export function handoffVerdict(answer: string) {
  const marked = blocks(stripBlocks(answer).join("\n")).filter((b) => MARKED.test(b)).at(-1);

  return marked === undefined ? undefined : ({ state: "open_decision", excerpt: marked, source: "jev" } satisfies Verdict);
}
