import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { callCancelled, callCtx } from "../core/call-context.js";
import { digestOrNull, fileDigest } from "../core/digest.js";
import type { Finding, PostToolUseHookInput } from "../core/hook-types.js";
import { formatFindings } from "../core/report-text.js";
import { GIT_TIMEOUT_MS } from "../core/timeouts.js";
import { journalTail } from "../edits/journal.js";
import { POOL_AGENT } from "../edits/pool.js";
import { recordEdit } from "../edits/record-edit.js";
import { journal, ownerOf } from "../edits/records.js";
import { settleClean, settleFindings } from "../edits/settle.js";
import { scopedTarget, scratchpadOf } from "../edits/target-scope.js";
import { written } from "../edits/written.js";
import { lintResolved } from "../tools/lint-pipeline.js";
import { acquireSlot, admitGit, gitDirOf, slotDeadlineMs } from "./slots.js";
import { debugLine } from "../core/debug.js";

const execFileAsync = promisify(execFile);

/**
 * FileChanged: lint a watched file changed outside Write/Edit, whole file (no edit-range gate). Skips, first match
 * wins: `unlink` event; out of scope (`scopedTarget`); content still equal to the digest Write/Edit recorded; the git
 * gate (F41): while the repo's `index.lock` exists (`gitDirOf`; a git operation is still writing) the call polls every
 * 100 ms without a git permit, up to one `GIT_TIMEOUT_MS` deadline it shares with the `git status` after it; then git
 * says ignored (`!!`) or unchanged (empty status), or, during a stopped merge or rebase (`MERGE_HEAD`, `rebase-merge`,
 * `rebase-apply` in the git dir), the file is unmerged or staged-only. The `git status` is async (the server's event
 * loop stays free) and at most `GIT_GATE_MAX` spawns run at a time over all calls (`admitGit`: a burst of events does
 * not spawn all at once). Every git skip deletes the whole-file record this call journaled, so the Stop/SubagentStop
 * sweep does not lint the file either; this holds for every cause of a clean or ignored verdict (a pull, a branch
 * switch, `checkout -- f`, `restore`, `reset --hard`, `stash`, an editor writing back committed bytes). A git failure
 * (no git, not a repo, timeout) lints; no git dir found means no lock wait and no merge-state check. A call cancelled
 * during the lock wait returns and keeps its record. Then waits for one of the server process's `FILE_CHANGED_SLOTS`
 * slots (`acquireSlot`, FIFO) until `FILE_CHANGED_BUDGET_MS` minus the file's lint budget of call time; no slot in
 * time skips with a stderr note. Inside `lintResolved` the whole-project check (tsc, go vet/golangci-lint, cargo) runs
 * through `coalesceProjectCheck`: once per burst and project (F13). Settle window (F34, F40): once the digest check
 * says the content changed, a whole-file edit is journaled (`recordEdit`, before the first `await`) under the owner
 * the server picked, because a FileChanged event names no agent: with no active subagent the main conversation, linted
 * and held as follows (a clean lint clears the file's records, and findings are held by `settleFindings` after the
 * slot is released); while a subagent of the session is active the server (`file_changed`) passes
 * `agent_id: POOL_AGENT`, the record is journaled under the session's pool owner (`poolOwnerOf`) and the call ends
 * after the git gate with `{}` (no slot, no lint, nothing held or delivered): the sweep of the last SubagentStop (or of
 * the main Stop once no subagent is active) lints the final state. Returns {} for every skip and on any error (fail open).
 *
 * @param args - The FileChanged hook payload.
 * @returns The hook result: findings as additionalContext, or an empty object.
 */
export async function fileChangedHandler(args: PostToolUseHookInput) {
  try {
    if (args?.event === "unlink") {
      return {};
    }

    const cwd = args?.cwd;
    const file = args?.file_path;

    if (typeof cwd !== "string" || !cwd || typeof file !== "string" || !file) {
      return {};
    }

    const s = scopedTarget(cwd, file, scratchpadOf(args));

    if (!s) {
      return {};
    }

    const recorded = written.get(s.real);

    if (recorded !== undefined) {
      if (recorded === fileDigest(s.fp)) {
        return {};
      }

      written.delete(s.real);
    }

    const owner = ownerOf(args);
    const rec = recordEdit(s.fp, s.real, null, undefined, undefined, owner, null, cwd);

    const skip = () => {
      if (rec) {
        journal.delete(rec.name);
      }

      return {};
    };

    const gitDir = gitDirOf(path.dirname(s.real));
    const gitEnd = Date.now() + GIT_TIMEOUT_MS;

    while (gitDir !== null && existsSync(path.join(gitDir, "index.lock"))) {
      if (callCtx.getStore()?.signal.aborted) {
        return {};
      }

      if (Date.now() >= gitEnd) {
        break;
      }

      await sleep(100);
    }

    const releaseGit = await admitGit();

    try {
      if (callCtx.getStore()?.signal.aborted) {
        return {};
      }

      const { stdout } = await execFileAsync("git", ["--no-optional-locks", "--literal-pathspecs", "status", "--porcelain", "--untracked-files=normal", "--ignored=matching", "--", s.real], {
        cwd: path.dirname(s.real),
        encoding: "utf8",
        timeout: Math.max(1, gitEnd - Date.now()),
      });

      if (stdout === "" || stdout.startsWith("!!")) {
        return skip();
      }

      if (gitDir !== null && /^(?:DD|AU|UD|UA|DU|AA|UU|[MADRC] )$/.test(stdout.slice(0, 2)) && ["MERGE_HEAD", "rebase-merge", "rebase-apply"].some((n) => existsSync(path.join(gitDir, n)))) {
        return skip();
      }
    } catch (error) {
      debugLine("the git status gate", error);
    } finally {
      releaseGit();
    }

    if (args.agent_id === POOL_AGENT) {
      return {};
    }

    const release = await acquireSlot(slotDeadlineMs(path.extname(s.fp).toLowerCase()));

    if (release === null) {
      process.stderr.write(`universal-lint: FileChanged: no lint slot free in time, ${s.fp} not linted\n`);

      return {};
    }

    let kept: Array<Finding> = [];
    let d0: string | null = null;
    let d1: string | null = null;

    try {
      d0 = digestOrNull(s.fp);

      const t0 = journalTail(rec);

      kept = await lintResolved(s.fp, cwd, null, "FileChanged", typeof args.session_id === "string" ? args.session_id : "");

      if (callCancelled()) {
        return {};
      }

      if (journalTail(rec) === t0) {
        d1 = digestOrNull(s.fp);
      }

      if (kept.length === 0) {
        settleClean(rec, owner, d0 !== null && d0 === d1);
      }
    } finally {
      release();
    }

    return formatFindings(await settleFindings(kept, s.fp, rec, d0, d1, owner), "FileChanged", "universal-lint (changed outside Write/Edit)");
  } catch {
    return {};
  }
}
