import { clip } from "./context.js";
import type { SessionMessage } from "./transcript.js";

/** The summarizer model of a Haiku compaction. */
export const COMPACT_MODEL = "claude-haiku-5-5";
/** The most tokens Haiku may write for a summary; a reply that uses all of them was cut off. */
export const COMPACT_MAX_TOKENS = 16_000;
const COMPACT_MAX_CHARS = 2_400_000;
const COMPACT_TAIL = 6;

/** The system prompt of a Haiku compaction. */
export const COMPACT_SYSTEM = `You compact a conversation between a user and Claude Code, an AI coding agent, so the work can continue
in a fresh context that holds only your summary. Whoever reads it next knows nothing else about the conversation.

Write a detailed summary with these sections:
1. Primary request and intent: everything the user asked for, in detail, including changes of mind.
2. Key technical concepts: technologies, frameworks, constraints and decisions.
3. Files and code: every file read, created or edited, why it matters, and the important snippets or signatures.
4. Errors and fixes: what went wrong, how it was fixed, and any feedback the user gave about it.
5. Problem solving: what was solved and what is still being worked out.
6. All user messages: every message the user wrote that is not a tool result, briefly and in order.
7. Pending tasks: what the user asked for that is not done.
8. Current work: exactly what was being done right before this summary, with file names and code. The last few
messages come nearly uncut: carry the code and errors from them over in full, since the next step builds on them.
9. Next step: the next step, only if it follows directly from the user's latest request, quoting that request.

Be precise: keep names, paths, numbers, commands and error messages exact. Leave out pleasantries.
Reply with the summary only.`;

function compactTranscript(messages: ReadonlyArray<SessionMessage>, toolChars = 2000, tailChars = 20_000) {
  const tailFrom = messages.length - COMPACT_TAIL;
  const carried = new Set(messages.flatMap((m) => (m.toolResults ?? []).map((r) => r.tool_use_id)));

  return messages
    .map((m, i) => {
      const tail = i >= tailFrom;
      const resultChars = tail ? tailChars : toolChars;
      const lines = [`${m.role === "user" ? "USER" : "CLAUDE"}: ${m.text}`.trimEnd()];

      for (const t of m.toolUses) {
        lines.push(`  [${t.tool} ${clip(JSON.stringify(t.input), tail ? tailChars : 400)}]`);

        if (t.text && !carried.has(t.tool_use_id)) {
          lines.push(`  → ${clip(t.text, resultChars)}`);
        }
      }

      for (const r of m.toolResults ?? []) {
        if (r.text) {
          lines.push(`  → ${clip(r.text, resultChars)}`);
        }
      }

      return lines.join("\n");
    })
    .join("\n\n");
}

/**
 * The transcript for Haiku, shortened once when it is too long.
 *
 * @param messages - The transcript.
 * @returns The text, or `undefined` when even the short form is too long.
 */
export function haikuTranscript(messages: ReadonlyArray<SessionMessage>) {
  let t = compactTranscript(messages);

  if (t.length > COMPACT_MAX_CHARS) {
    t = compactTranscript(messages, 300, 4000);
  }

  return t.length > COMPACT_MAX_CHARS ? undefined : t;
}
