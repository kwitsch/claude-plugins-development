import { callCancelled } from "../core/call-context.js";
import { digest, digestOrNull } from "../core/digest.js";
import type { PostToolUseHookInput } from "../core/hook-types.js";
import { formatFindings } from "../core/report-text.js";
import { editHunks, editRanges } from "../edits/hunks.js";
import { journalTail } from "../edits/journal.js";
import { pendingUnion } from "../edits/pending-ranges.js";
import { recordEdit } from "../edits/record-edit.js";
import { ownerOf } from "../edits/records.js";
import { settleClean, settleFindings } from "../edits/settle.js";
import { postToolScope } from "../edits/target-scope.js";
import { hasForeignLineBreak, recordWrittenFor, writtenContent } from "../edits/written.js";
import { lintResolved } from "../tools/lint-pipeline.js";

/**
 * The lint_file tool handler (PostToolUse Write|Edit). Resolves to {} on every guard failure / clean / skip or rejection (fail open); async since F18.
 *
 * @remarks
 * Settle window (F34, F40): the edit is journaled under its owner (`recordEdit` with the digest of an Edit's
 * `originalFile` as `before`). A subagent's edit ends there: its findings would wake the main conversation, so the
 * SubagentStop sweep (`sweepHandler`) lints the file once and reports to the agent that made the edit. Otherwise the
 * lint runs between two digests of the file (`d0`, `d1`), gated against the lines of every pending edit of the file
 * (`pendingUnion`); a clean lint clears the records, findings are held by `settleFindings` before they are
 * formatted. Takes no slot or lock.
 *
 * @param args - The PostToolUse hook payload.
 * @returns The hook result: findings as additionalContext, or an empty object.
 */
export async function lintFileHandler(args: PostToolUseHookInput, scoped: { fp: string; real: string } | null = postToolScope(args)) {
  try {
    const resolved = scoped?.fp;

    if (!scoped || !resolved) {
      return {};
    }

    const ranges = editRanges(args);

    if (ranges?.length === 0) {
      return {};
    }

    const original = args.tool_response?.originalFile;
    const before = typeof original === "string" ? digest(original) : null;
    const wc = writtenContent(args);
    const owner = ownerOf(args);
    const rec = recordEdit(resolved, scoped.real, editHunks(args), before, wc === null ? null : digest(wc), owner, ranges, args.cwd);

    if (rec && typeof args.agent_id === "string" && args.agent_id) {
      return {};
    }

    const odd = hasForeignLineBreak(resolved);
    const d0 = digestOrNull(resolved);
    const t0 = journalTail(rec);

    const kept = await lintResolved(resolved, args.cwd, odd ? null : pendingUnion(rec, owner, d0, ranges), "PostToolUse");

    if (callCancelled()) {
      return {};
    }

    const d1 = journalTail(rec) === t0 ? digestOrNull(resolved) : null;

    if (kept.length === 0) {
      settleClean(rec, owner, d0 !== null && d0 === d1);
    }

    return formatFindings(await settleFindings(kept, resolved, rec, d0, d1, owner), "PostToolUse", "universal-lint");
  } catch {
    return {};
  }
}

/**
 * A Write/Edit (the mod's `file_edited` call): scopes the edit, records its digest and lints the file.
 *
 * @param args - The PostToolUse hook payload.
 * @returns The hook result: findings as additionalContext, or an empty object.
 */
export async function editedHandler(args: PostToolUseHookInput) {
  const scoped = postToolScope(args);

  recordWrittenFor(scoped, args);

  return lintFileHandler(args, scoped);
}
