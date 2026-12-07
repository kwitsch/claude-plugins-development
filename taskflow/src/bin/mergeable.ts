import type { JsonValue as Json } from "claude-code";
import { DeadlineError, ShipError } from "./errors.js";
import { run, sleep } from "./run.js";

/** A code host the Ship phase supports. */
export type Platform = "github" | "gitlab";

/** The outcome of {@link ensureMergeable}; all four mean: proceed into the ci-monitor loop. */
export type MergeState = "clean" | "unknown" | "rebased" | "resolved";

type MergeClass = "clean" | "behind" | "conflict";

const UNREADABLE = Symbol("unreadable");

type Ctx = {
  platform: Platform;
  branch: string;
  base: string;
  prId: string;
  retries: number;
  retriesText: string;
  sleepSeconds: number;
};

function parse(out: string) {
  try {
    return JSON.parse(out) as unknown;
  } catch {
    return UNREADABLE;
  }
}

const isRecord = (value: unknown): value is Record<string, Json> => typeof value === "object" && value !== null;

function get(doc: unknown, key: string) {
  if (doc === null) {
    return null;
  }

  if (doc === UNREADABLE || !isRecord(doc) || Array.isArray(doc)) {
    return UNREADABLE;
  }

  return doc[key];
}

function jqAlt(v: unknown, d: string) {
  if (v === UNREADABLE) {
    return "";
  }

  if (v === null || v === undefined || v === false) {
    return d;
  }

  return typeof v === "string" ? v : JSON.stringify(v);
}

function retryPoll(ctx: Ctx, attempt: () => boolean, presleep = false) {
  for (let i = 1; i <= ctx.retries; i++) {
    if (presleep) {
      sleep(ctx.sleepSeconds);
    }

    if (attempt()) {
      return true;
    }

    if (!presleep && i < ctx.retries) {
      sleep(ctx.sleepSeconds);
    }
  }

  return false;
}

function classifyGithubAttempt(ctx: Ctx) {
  const r = run("gh", ["pr", "view", ctx.prId, "--json", "mergeable,mergeStateStatus"]);

  if (!r.ok || r.out === "") {
    return null;
  }

  const doc = parse(r.out);
  const mss = jqAlt(get(doc, "mergeStateStatus"), "UNKNOWN");
  const mergeable = jqAlt(get(doc, "mergeable"), "UNKNOWN");

  if (mss === "DIRTY" || mergeable === "CONFLICTING") {
    return "conflict";
  }

  if (mss === "BEHIND") {
    return "behind";
  }

  if (mss === "UNKNOWN" || mergeable === "UNKNOWN") {
    return null;
  }

  return "clean";
}

function classifyGitlabAttempt(ctx: Ctx) {
  const r = run("glab", ["api", `projects/:id/merge_requests/${ctx.prId}`]);

  if (!r.ok || r.out === "") {
    return null;
  }

  const doc = parse(r.out);
  const dms = jqAlt(get(doc, "detailed_merge_status"), "");
  const ms = jqAlt(get(doc, "merge_status"), "");

  if (dms === "conflict" || (dms === "" && ms === "cannot_be_merged")) {
    return "conflict";
  }

  if (dms === "need_rebase") {
    return "behind";
  }

  if (dms === "unchecked" || dms === "checking" || (dms === "" && ms === "unchecked")) {
    return null;
  }

  return "clean";
}

interface Found {
  value?: MergeClass;
}

function classify(ctx: Ctx) {
  const attempt = ctx.platform === "github" ? classifyGithubAttempt : classifyGitlabAttempt;
  const found: Found = {};

  const done = retryPoll(ctx, () => {
    const c = attempt(ctx);

    if (c !== null) {
      found.value = c;
    }

    return c !== null;
  });

  return done && found.value !== undefined ? found.value : "unknown";
}

function gitlabRebaseAttempt(ctx: Ctx) {
  const r = run("glab", ["api", `projects/:id/merge_requests/${ctx.prId}`]);

  if (!r.ok) {
    return false;
  }

  const doc = parse(r.out);
  const merr = jqAlt(get(doc, "merge_error"), "null");

  if (merr !== "" && merr !== "null") {
    throw new ShipError(`GitLab rebase reported merge_error: ${merr}`);
  }

  return jqAlt(get(doc, "rebase_in_progress"), "false") === "false";
}

function remediateBehind(ctx: Ctx) {
  if (ctx.platform === "github") {
    if (!run("gh", ["pr", "update-branch", ctx.prId]).ok) {
      throw new ShipError(`gh pr update-branch ${ctx.prId} failed`);
    }

    return;
  }

  if (!run("glab", ["api", "-X", "PUT", `projects/:id/merge_requests/${ctx.prId}/rebase`]).ok) {
    throw new ShipError(`glab rebase API failed for MR ${ctx.prId}`);
  }

  if (!retryPoll(ctx, () => gitlabRebaseAttempt(ctx), true)) {
    throw new ShipError(`GitLab rebase still in progress for MR ${ctx.prId} after ${ctx.retriesText} poll attempts`);
  }
}

function remediateConflict(ctx: Ctx) {
  let merged = false;

  try {
    if (!run("git", ["fetch", "origin", ctx.base]).ok) {
      throw new ShipError(`git fetch origin ${ctx.base} failed`);
    }

    if (!run("git", ["merge", "--no-edit", "--no-stat", "-X", "ours", `origin/${ctx.base}`]).ok) {
      if (run("git", ["ls-files", "--unmerged"]).out !== "") {
        run("git", ["merge", "--abort"]);

        throw new ShipError("merge -X ours left unmerged paths (add/add, rename/modify, modify/delete, or binary conflict); aborted without force-picking a side");
      }

      run("git", ["merge", "--abort"]);

      throw new ShipError(`git merge -X ours origin/${ctx.base} failed`);
    }

    merged = true;

    if (!run("git", ["push", "origin", ctx.branch]).ok) {
      throw new ShipError(`git push origin ${ctx.branch} rejected (remote moved); not force-pushing`);
    }
  } catch (error) {
    if (error instanceof DeadlineError) {
      leaveCleanTree(error, ctx, merged);
    }

    throw error;
  }

  if (classify(ctx) === "conflict") {
    throw new ShipError("merge-state still conflicting after -X ours resolution and push");
  }
}

function leaveCleanTree(e: DeadlineError, ctx: Ctx, merged: boolean) {
  if (merged) {
    const sha = run("git", ["rev-parse", "--short", "HEAD"], true).out;

    e.note = `unpushed local merge commit ${sha} of origin/${ctx.base} remains on ${ctx.branch}`;
  } else if (run("git", ["rev-parse", "-q", "--verify", "MERGE_HEAD"], true).ok) {
    run("git", ["merge", "--abort"], true);
  }
}

/**
 * Classifies, remediates and names the outcome. Reads SHIP_MERGE_POLL_RETRIES (default 3) and
 * SHIP_MERGE_POLL_INTERVAL (seconds, default 5, fractions allowed) from the environment on every call.
 *
 * @param platform - The PR/MR's platform.
 * @param branch - Work / PR source branch.
 * @param base - Base branch, never modified.
 * @param prId - GitHub PR number / GitLab MR iid.
 * @returns The mergeState value.
 * @throws {@link ShipError} when remediation fails; {@link DeadlineError} when a deadline set by the caller passes.
 */
export function ensureMergeable(platform: Platform, branch: string, base: string, prId: string) {
  const retriesText = process.env.SHIP_MERGE_POLL_RETRIES || "3";
  const ctx: Ctx = { platform, branch, base, prId, retries: Number(retriesText), retriesText, sleepSeconds: Number(process.env.SHIP_MERGE_POLL_INTERVAL || "5") };
  const cls = classify(ctx);

  if (cls === "behind") {
    remediateBehind(ctx);

    if (classify(ctx) === "conflict") {
      remediateConflict(ctx);

      return "resolved";
    }

    return "rebased";
  }

  if (cls === "conflict") {
    remediateConflict(ctx);

    return "resolved";
  }

  return cls;
}
