import { randomUUID } from "node:crypto";
import path from "node:path";
import { callCancelled, elapsedMs } from "../core/call-context.js";
import { digestOrNull } from "../core/digest.js";
import type { Finding, PostToolUseHookInput } from "../core/hook-types.js";
import { FILE_CHANGED_SLOTS } from "../core/limits.js";
import { formatFindings } from "../core/report-text.js";
import { clearRecords, readRecords } from "../edits/journal.js";
import { pendingRanges } from "../edits/pending-ranges.js";
import { poolOwnerOf } from "../edits/pool.js";
import { activity, journal, ownerOf } from "../edits/records.js";
import type { PendingRecord } from "../edits/records.js";
import { PENDING_TTL_MS } from "../edits/settle-wait.js";
import { blocked, markBlocked, stopAlreadyBlocked } from "../edits/stop-gate.js";
import { scopedTarget, scratchpadOf } from "../edits/target-scope.js";
import { hasForeignLineBreak } from "../edits/written.js";
import { lintResolved } from "../tools/lint-pipeline.js";
import { projectLast } from "./coalesce.js";
import { slotDeadlineMs } from "./slots.js";
import { debugLine } from "../core/debug.js";

/**
 * Stop / SubagentStop: lint every file whose edits by this owner (the main conversation, or the stopping subagent)
 * no report has covered yet, in its final state, and report the findings once (F40).
 *
 * @remarks
 * Pending are the journal records of the owner: every edit of a subagent (its PostToolUse lint is skipped), and for
 * the main conversation the edits whose lint was superseded, is still held, saw the file change, or died. With
 * `withPool` the records of the session's subagent pool (`poolOwnerOf`: FileChanged events journaled while a subagent
 * was active) are pending too, claimed together with the owner's: records of both owners of one file form one group,
 * sorted by sequence, so the file is linted once (a whole-file pool record makes the pending ranges the whole file via
 * `pendingRanges`). Each file is claimed by removing its newest record (a held lint claims the same way, so one of the
 * two reports), scoped again, gated against the lines of its pending edits (`pendingRanges`) and linted, at most
 * `FILE_CHANGED_SLOTS` files at a time (project checks coalesce within this one sweep only: its coverage stamp key is
 * unique per call, so no other owner's sweep or a cancelled one skips a check whose findings it never received); a file whose lint could not end before the hook timeout (`slotDeadlineMs`) is
 * left pending. A cancelled sweep restores the claimed records of both owners. A report sets the stopping owner's stop
 * marker (`markBlocked`; never the pool's); the stop that follows it (`stop_hook_active`) is let through without a
 * sweep, so the hook never loops. Fails open to {}.
 *
 * @param args - The Stop or SubagentStop hook payload.
 * @param withPool - Also claim the session's pool records (the last known active subagent's stop, or the main Stop with no live subagent).
 * @returns The hook result: findings as additionalContext, or an empty object.
 */
export async function sweepHandler(args: PostToolUseHookInput, withPool = false) {
  try {
    const ev = args.hook_event_name === "SubagentStop" ? "SubagentStop" : "Stop";
    const owner = ownerOf(args);
    const owners = withPool ? [owner, poolOwnerOf(args.session_id)] : [owner];

    if (stopAlreadyBlocked(args)) {
      return {};
    }

    pruneActivity();

    const groups = new Map<string, Array<string>>();

    for (const n of [...journal.keys()].sort()) {
      if (!owners.some((o) => n.endsWith(`-${o}.json`))) {
        continue;
      }

      const key = n.split("-")[0];

      groups.set(key, [...(groups.get(key) ?? []), n]);
    }

    const files = [...groups.values()];
    const coverage = `${typeof args.session_id === "string" ? args.session_id : ""}\0sweep:${randomUUID()}`;
    const found: Array<Array<Finding>> = files.map(() => []);
    const claims: Array<{ names: ReadonlyArray<string>; recs: ReadonlyArray<PendingRecord> }> = [];
    let next = 0;

    const lane = async () => {
      while (next < files.length && !callCancelled()) {
        const i = next++;

        try {
          found[i] = await sweepFile(files[i], args, claims, coverage);
        } catch (error) {
          debugLine("a swept file", error);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(FILE_CHANGED_SLOTS, files.length) }, lane));

    if (callCancelled()) {
      restoreClaims(claims);

      return {};
    }

    const out = formatFindings(found.flat(), ev, "universal-lint");

    if (out.hookSpecificOutput) {
      markBlocked(owner);
    }

    return out;
  } catch {
    return {};
  }
}

function pruneActivity() {
  for (const m of [activity, blocked, projectLast]) {
    for (const [o, at] of m) {
      if (Date.now() - at > PENDING_TTL_MS) {
        m.delete(o);
      }
    }
  }
}

async function sweepFile(names: ReadonlyArray<string>, args: PostToolUseHookInput, claims: Array<{ names: ReadonlyArray<string>; recs: ReadonlyArray<PendingRecord> }>, coverage: string) {
  let recs: Array<PendingRecord> | null = null;

  try {
    recs = readRecords(names);
  } catch (error) {
    debugLine("reading the journal records", error);
  }

  const last = recs?.at(-1);
  const known = typeof last?.fp === "string" && typeof last.cwd === "string";

  if (known && elapsedMs() >= slotDeadlineMs(path.extname(last.fp).toLowerCase())) {
    return [];
  }

  if (!journal.delete(names.at(-1) ?? "")) {
    throw new Error("claimed");
  }

  clearRecords(names);

  if (recs) {
    claims.push({ names, recs });
  }

  if (!recs || !known) {
    return [];
  }

  const s = scopedTarget(last.cwd, last.fp, scratchpadOf(args));

  if (!s) {
    return [];
  }

  let ranges: Array<[number, number]> | null = null;

  try {
    if (!hasForeignLineBreak(s.fp)) {
      ranges = pendingRanges(recs, digestOrNull(s.fp));
    }
  } catch (error) {
    debugLine("computing the pending edit ranges", error);
  }

  return lintResolved(s.fp, last.cwd, ranges, "FileChanged", coverage);
}

function restoreClaims(claims: ReadonlyArray<{ names: ReadonlyArray<string>; recs: ReadonlyArray<PendingRecord> }>) {
  for (const c of claims) {
    for (let i = 0; i < c.names.length; i++) {
      journal.set(c.names[i], c.recs[i]);
    }
  }
}
