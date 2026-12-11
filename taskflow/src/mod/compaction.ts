import type { SessionMessage } from "claude-code";

/** The start of the user row Claude Code writes after a compaction (`/compact` and auto-compact; live 2.1.325). */
export const COMPACTION_PREFIX = "This session is being continued from a previous conversation that ran out of context.";

/**
 * The compaction mark of the main transcript: how many compaction summaries it holds and the text of the last one. A
 * manual compaction adds a summary row (the count grows, earlier rows stay); an auto-compaction restarts the rows at a
 * new summary (the text changes). Either way the mark changes.
 *
 * @param rows - The main conversation's rows as `$.session.messages({})` answers them.
 * @returns `<count>:<text of the last summary>`; `"0:"` when there is none. Only user rows whose text starts with
 * {@link COMPACTION_PREFIX} count.
 */
export function compactionMark(rows: ReadonlyArray<SessionMessage>) {
  let count = 0;
  let last = "";

  for (const r of rows) {
    const text: unknown = r.text;

    if (r.role !== "user" || typeof text !== "string" || !text.startsWith(COMPACTION_PREFIX)) {
      continue;
    }

    count++;

    last = text;
  }

  return `${count}:${last}`;
}
