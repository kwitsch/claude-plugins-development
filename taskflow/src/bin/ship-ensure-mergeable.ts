#!/usr/bin/env node
// ship-ensure-mergeable.mjs <platform> <branch> <base> <pr-id>: make the PR/MR mergeable before the Ship phase enters
// the ci-monitor loop, so CI actually starts. Since taskflow 3.5.8 a standalone tool: the shipper runs ship-pr.mjs,
// which runs the same logic (mergeable.ts, inlined into both bins) in-process. Reads the platform merge-state; a
// branch BEHIND its base is updated/rebased through the platform's own API; merge CONFLICTS are auto-resolved locally
// with `git merge -X ours` (the PR/head branch wins every conflicting hunk) and pushed without force. Any conflict
// shape `-X ours` cannot cleanly resolve (add/add, rename/modify, modify/delete, binary), and any API/CLI/push
// failure, exits 1 (blocked).
//
// It never force-pushes (neither force nor force-with-lease), never merges the PR/MR itself, never enables
// auto-merge, and never retargets or touches the base. All git commands run in the caller's cwd (the worktree with
// the work branch checked out). Each child process gets a 120 s timeout (since 3.5.8); there is no overall deadline.
//
// Args: platform (github | gitlab), branch (work / PR source branch), base (base branch, never modified),
// pr-id (GitHub PR number / GitLab MR iid).
// stdout (success): one line `mergeState=<clean|rebased|resolved|unknown>`; all four mean: proceed into the
// ci-monitor loop. stderr (failure): a human-readable reason.
// Exit codes: 0 success, 1 remediation failed (shipper reports "blocked"), 64 usage error.
// Env overrides (mainly for tests): SHIP_MERGE_POLL_INTERVAL seconds between polls (default 5, fractions allowed),
// SHIP_MERGE_POLL_RETRIES poll attempts (default 3). Ported 1:1 from the bash script of taskflow 2.2.0,
// including jq's `//` semantics: unparsable JSON yields empty fields.
import { ensureMergeable, ShipError } from "./mergeable.js";

/** The command-line arguments after the script path. */
const ARGV = process.argv.slice(2);

/** Platform, work branch, base branch and PR/MR id (empty when missing). */
const [PLATFORM = "", BRANCH = "", BASE = "", PR_ID = ""] = ARGV;

if (ARGV.length !== 4 || !PLATFORM || !BRANCH || !BASE || !PR_ID) {
  process.stderr.write("usage: ship-ensure-mergeable.mjs <github|gitlab> <branch> <base> <pr-id>\n");

  process.exitCode = 64;
} else if (PLATFORM !== "github" && PLATFORM !== "gitlab") {
  process.stderr.write(`unknown platform: ${PLATFORM} (expected github or gitlab)\n`);

  process.exitCode = 64;
} else {
  try {
    process.stdout.write(`mergeState=${ensureMergeable(PLATFORM, BRANCH, BASE, PR_ID)}\n`);
  } catch (error) {
    if (!(error instanceof ShipError)) {
      throw error;
    }

    process.stderr.write(`ship-ensure-mergeable: ${error.message}\n`);

    process.exitCode = 1;
  }
}
