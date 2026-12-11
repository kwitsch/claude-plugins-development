import { fileDigest, hashPath } from "../core/digest.js";
import type { EditHunk } from "./hunks.js";
import { activity, journal, ownerOf } from "./records.js";
import { PENDING_TTL_MS } from "./settle-wait.js";

let journalSeq = 0;

const JOURNAL_PRUNE_MS = 1000;

let lastPrune = 0;

/**
 * Journal one edit of a file in the server's memory: `<hashPath(real)>-<seq 12 digits>-<ms 15 digits>-<owner>.json`
 * holding the edit's hunks (null = whole file), its changed lines, the digest of the file after it, `before` (the
 * digest of the file the hunks apply to: an Edit's `originalFile`; null without hunks) and the file path and cwd its
 * lint needs. The names sort by the sequence number, so a wall clock that steps back cannot make a later edit sort
 * before an earlier one; the milliseconds are only for the age prune. The record stays until a report covers it
 * (`settleFindings`, `sweepHandler`) or a lint finds the file clean. Also renews the owner's activity. Records dated
 * more than `PENDING_TTL_MS` ago are pruned first, at most once per `JOURNAL_PRUNE_MS`.
 * Fails open to null (an unreadable file for the digest; the lint then reports at once).
 *
 * @param fp - Lexical path of the edited file (read for the digest when `written` is not given).
 * @param real - Real path of the file (the key).
 * @param hunks - The edit's hunks, null when the whole file counts as edited.
 * @param before - Digest of the content the hunks apply to, or null (unknown, or no hunks).
 * @param written - Digest of the content the tool wrote (null: unknown); omitted, the disk is hashed (FileChanged).
 * @param owner - The `ownerOf` value of the payload.
 * @param ranges - The edit's changed lines; null or omitted when the whole file counts as edited.
 * @param cwd - The payload cwd.
 * @returns The record handle, or null on any error.
 */
export function recordEdit(
  fp: string,
  real: string,
  hunks: Array<EditHunk> | null,
  before?: string | null,
  written?: string | null,
  owner: string = ownerOf(undefined),
  ranges?: Array<[number, number]> | null,
  cwd = "",
) {
  try {
    const now = Date.now();

    if (now - lastPrune >= JOURNAL_PRUNE_MS || now < lastPrune) {
      lastPrune = now;

      for (const n of journal.keys()) {
        if (now - Number(n.split("-")[2]) > PENDING_TTL_MS) {
          journal.delete(n);
        }
      }
    }

    const key = hashPath(real);
    const name = `${key}-${String(journalSeq++).padStart(12, "0")}-${String(now).padStart(15, "0")}-${owner}.json`;

    journal.set(name, { hunks, ranges: ranges ?? null, digest: written === undefined ? fileDigest(fp) : written, before: before ?? null, fp, cwd });

    activity.set(owner, now);

    return { key, name };
  } catch {
    return null;
  }
}
