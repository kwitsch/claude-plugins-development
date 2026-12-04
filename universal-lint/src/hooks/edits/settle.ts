import { setTimeout as sleep } from "node:timers/promises";
import { digestOrNull } from "../core/digest.js";
import type { Finding } from "../core/hook-types.js";
import { clearRecords, lastActivity, recordNames } from "./journal.js";
import { journal, ownerOf } from "./records.js";
import type { EditRecord } from "./records.js";
import { SETTLE_POLL_MS, settleWaitMs } from "./settle-wait.js";

export function settleClean(rec: EditRecord | null, owner: string, unchanged: boolean) {
  if (!rec || !unchanged) {
    return;
  }

  clearRecords(recordNames(rec.key, owner).filter((n) => n <= rec.name));
}

/**
 * The settle window (F34, F40): hold the findings of a finished lint until the owner of the edit has made no
 * Write/Edit for the quiet time (`settleWaitMs`), then report them only when this lint still covers the newest state
 * of the file.
 *
 * @remarks
 * Nothing is reported (`[]`, the journal records stay) when the file changed while the linter ran (`d0 !== d1`), a
 * newer record of the file and owner exists (that edit's lint gates against the lines of every pending edit and
 * reports what persists), or the file changed outside Write/Edit during the hold (FileChanged lints a watched file):
 * whatever lint follows, or else the sweep at Stop/SubagentStop (`sweepHandler`), reports the final state. The own
 * record gone means a sweep or a later clean lint already covered it. Reporting claims the own record by deleting it
 * from the journal map (a sweep claims the same way, so one of the two reports) and clears the older records of the
 * file and owner. No own record or an unreadable file (`d0 === null`) mean "cannot tell": the findings are returned
 * at once (fail open, reported).
 *
 * @param findings - The gated findings of the lint.
 * @param resolved - Lexical absolute path of the linted file.
 * @param rec - The lint's own journal record, or null.
 * @param d0 - Digest of the file right before the lint started, or null.
 * @param d1 - Digest of the file right after the lint ended, or null (also when a journal record appeared during the lint).
 * @param owner - The `ownerOf` value of the payload.
 * @returns The findings to report now: all of them or none.
 */
export async function settleFindings(findings: Array<Finding>, resolved: string, rec: EditRecord | null, d0: string | null, d1: string | null, owner: string = ownerOf(undefined)) {
  if (findings.length === 0 || !rec || d0 === null) {
    return findings;
  }

  if (d0 !== d1) {
    return [];
  }

  let names: Array<string>;

  for (;;) {
    names = recordNames(rec.key, owner);

    if (names.at(-1) !== rec.name) {
      return [];
    }

    const left = settleWaitMs(undefined, Date.now() - lastActivity(owner));

    if (left <= 0) {
      break;
    }

    await sleep(Math.min(left, SETTLE_POLL_MS));
  }

  if (digestOrNull(resolved) !== d0) {
    return [];
  }

  if (!journal.delete(rec.name)) {
    return [];
  }

  clearRecords(names);

  return findings;
}
