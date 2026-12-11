import { carryLine } from "./hunks.js";
import { readRecords, recordNames } from "./journal.js";
import type { EditRecord, PendingRecord } from "./records.js";

/**
 * The lines every not yet reported edit of a file changed, in the coordinates of the content with digest `d0`: each
 * record's own lines, carried through the hunks of the records after it (`carryLine`).
 *
 * @remarks
 * Hunks are in the coordinates of the content they were cut from, so the records must form a chain: each `before`
 * equals the digest of the record before it, and the last digest equals `d0`. A broken chain (a change nobody
 * journaled, hooks that journaled out of edit order, a formatter that rewrote the file), a record without hunks or
 * lines (Write, FileChanged) and no record at all mean the whole file (null: report more, never less). One record
 * alone needs no chain: its own lines are used as they are, as before the journal existed.
 *
 * @param recs - The records of one file and owner, oldest first.
 * @param d0 - Digest of the content the linter reads.
 * @returns Inclusive 0-based line ranges, or null when the whole file counts as edited.
 */
export function pendingRanges(recs: ReadonlyArray<PendingRecord>, d0: string | null) {
  if (recs.length === 1) {
    return Array.isArray(recs[0].ranges) ? recs[0].ranges : null;
  }

  let lines: Array<[number, number]> | null = [];
  let prev: string | null | undefined;

  for (const r of recs) {
    const chained: boolean = prev === undefined || (prev !== null && r.before === prev);

    if (lines === null || !chained || !Array.isArray(r.hunks) || !Array.isArray(r.ranges)) {
      lines = null;
    } else {
      const hunks = r.hunks;
      const carried: Array<[number, number]> = [];

      for (const [s, e] of lines) {
        for (let l = s; l <= e; l++) {
          const n = carryLine(l, hunks);

          if (n !== null) {
            carried.push([n, n]);
          }
        }
      }

      lines = [...carried, ...r.ranges];
    }

    prev = r.digest;
  }

  return typeof prev === "string" && prev === d0 ? lines : null;
}

export function pendingUnion(rec: EditRecord | null, owner: string, d0: string | null, fallback: Array<[number, number]> | null) {
  if (!rec) {
    return fallback;
  }

  return pendingRanges(readRecords(recordNames(rec.key, owner)), d0);
}
