import { spawnSync } from "node:child_process";

/** A code host the Ship phase supports. */
export type Platform = "github" | "gitlab";

/** The outcome of {@link ensureMergeable}; all four mean: proceed into the ci-monitor loop. */
export type MergeState = "clean" | "unknown" | "rebased" | "resolved";

type MergeClass = "clean" | "behind" | "conflict";

/** A failure reason; the caller decides how to report it (stderr + exit 1, or a blocked JSON line). */
export class ShipError extends Error {}

/** The caller's overall deadline was reached before or during a spawn. */
export class DeadlineError extends ShipError {
  /** Extra state the caller names in its blocked detail (e.g. an unpushed local merge commit). */
  note?: string;
}

/** Per-spawn timeout cap in milliseconds. */
export const SPAWN_TIMEOUT_MS = 120_000;

const CLEANUP_TIMEOUT_MS = 10_000;

/** The outcome of one {@link run} call. */
export type RunResult = {
  /** The program ran and exited 0 (a spawn error or a timeout counts as failure, like bash's 127). */
  ok: boolean;
  /** Captured stdout with trailing newlines removed, as `$(...)` does. */
  out: string;
  /** Captured stderr, trimmed. */
  err: string;
  /** The spawn error code (`ENOENT` for a missing program, `ETIMEDOUT` for a timeout), when there was one. */
  code?: string;
};

type Ctx = {
  platform: Platform;
  branch: string;
  base: string;
  prId: string;
  retries: number;
  retriesText: string;
  sleepSeconds: number;
};

let deadline = Infinity;

let clock: () => number = Date.now;

let spawnTimeout = SPAWN_TIMEOUT_MS;

const UNREADABLE = Symbol("unreadable");

/**
 * Sets the absolute deadline for all later spawns and poll sleeps.
 *
 * @param atMs - Epoch milliseconds; `Infinity` removes the deadline (the default).
 * @param now - The clock the deadline is measured on (default `Date.now`).
 * @param spawnTimeoutMs - The per-spawn cap (default {@link SPAWN_TIMEOUT_MS}).
 */
export function setDeadline(atMs: number, now: () => number = Date.now, spawnTimeoutMs: number = SPAWN_TIMEOUT_MS): void {
  deadline = atMs;

  clock = now;

  spawnTimeout = spawnTimeoutMs;
}

/**
 * Runs a command without a shell in the caller's cwd. stdin is ignored; stdout and stderr are always captured, never
 * inherited or re-emitted; the spawn times out after min(SPAWN_TIMEOUT_MS, time left until the deadline).
 *
 * @param cmd - Program, looked up on PATH.
 * @param args - Arguments.
 * @param cleanup - A cleanup spawn: ignores the deadline and times out after 10 s (the only way past the deadline).
 * @returns The outcome, see {@link RunResult}.
 * @throws {@link DeadlineError} when the deadline passed before the spawn, or when a spawn whose timeout was capped to
 * the time left timed out. Neither applies with `cleanup`.
 */
export function run(cmd: string, args: Array<string>, cleanup = false): RunResult {
  const left = cleanup ? Infinity : deadline - clock();

  if (left <= 0) {
    throw new DeadlineError(`deadline reached before running ${cmd}`);
  }

  const r = spawnSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: cleanup ? CLEANUP_TIMEOUT_MS : Math.min(spawnTimeout, left) });
  const spawnError: NodeJS.ErrnoException | undefined = r.error;
  const code = spawnError?.code;

  if (code === "ETIMEDOUT" && left < spawnTimeout) {
    throw new DeadlineError(`deadline reached while running ${cmd}`);
  }

  const result: RunResult = {
    ok: r.error === undefined && r.status === 0,
    out: typeof r.stdout === "string" ? r.stdout.replace(/\n+$/, "") : "",
    err: typeof r.stderr === "string" ? r.stderr.trim() : "",
  };

  if (code !== undefined) {
    result.code = code;
  }

  return result;
}

function sleep(seconds: number): void {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return;
  }

  const ms = Math.min(seconds * 1000, deadline - clock());

  if (ms > 0) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  }
}

function parse(out: string): unknown {
  try {
    return JSON.parse(out) as unknown;
  } catch {
    return UNREADABLE;
  }
}

function get(doc: unknown, key: string): unknown {
  if (doc === null) {
    return null;
  }

  if (doc === UNREADABLE || typeof doc !== "object" || Array.isArray(doc)) {
    return UNREADABLE;
  }

  return (doc as Record<string, unknown>)[key];
}

function jqAlt(v: unknown, d: string): string {
  if (v === UNREADABLE) {
    return "";
  }

  if (v === null || v === undefined || v === false) {
    return d;
  }

  return typeof v === "string" ? v : JSON.stringify(v);
}

function retryPoll(ctx: Ctx, attempt: () => boolean, presleep = false): boolean {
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

function classifyGithubAttempt(ctx: Ctx): MergeClass | null {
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

function classifyGitlabAttempt(ctx: Ctx): MergeClass | null {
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

function classify(ctx: Ctx): MergeClass | "unknown" {
  const attempt = ctx.platform === "github" ? classifyGithubAttempt : classifyGitlabAttempt;
  const found: { value?: MergeClass } = {};

  const done = retryPoll(ctx, () => {
    const c = attempt(ctx);

    if (c !== null) {
      found.value = c;
    }

    return c !== null;
  });

  return done && found.value !== undefined ? found.value : "unknown";
}

function gitlabRebaseAttempt(ctx: Ctx): boolean {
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

function remediateBehind(ctx: Ctx): void {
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

function remediateConflict(ctx: Ctx): void {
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

function leaveCleanTree(e: DeadlineError, ctx: Ctx, merged: boolean): void {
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
export function ensureMergeable(platform: Platform, branch: string, base: string, prId: string): MergeState {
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
