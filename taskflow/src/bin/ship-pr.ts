#!/usr/bin/env node
// ship-pr.mjs <branch> <base> --title-file <path> --body-file <path> [--merge-check]: the Ship phase's push and PR/MR
// create-or-update, run once by agents/shipper.md. Steps: inputs (one-line title file, non-empty body file), preflight
// (clean tree, HEAD on <branch>), non-forced push of <branch> only, platform from the origin URL (github.com, gitlab.com,
// any other host by gh/glab auth probes), create-or-update (the update changes only title and body, never the base),
// and with --merge-check the merge check (ensureMergeable from mergeable.ts, in-process).
// stdout: exactly one JSON line for every exit: {status, url?, platform?, prId?, mergeState?, detail?}.
// Exit codes: 0 created/updated, 1 blocked, 64 usage error (bad arguments, unreadable title or body file, empty or
// multi-line title). One overall deadline of 540 s; each spawn gets min(120 s, time left).
// It never merges, never turns on automatic merging, never retargets or pushes the base and never pushes with force.
import { readFileSync } from "node:fs";
import { DeadlineError, ensureMergeable, run, setDeadline, ShipError } from "./mergeable.js";
import type { MergeState, Platform, RunResult } from "./mergeable.js";

/** The usage line: stderr and blocked detail of every argument error. */
const USAGE = "usage: ship-pr.mjs <branch> <base> --title-file <path> --body-file <path> [--merge-check]";

/** The overall deadline in milliseconds, below the Bash tool's 600 s cap. */
const DEADLINE_MS = 540_000;

/** An argument or input error: exit 64 instead of 1. */
class UsageError extends ShipError {}

/** A step name, recorded after the step finishes. */
type Step = "none" | "inputs" | "preflight" | "push" | "platform" | "create-or-update" | "merge-check";

/** The parsed command line. */
type Args = {
  /** Work branch, pushed to origin. */
  branch: string;
  /** Base branch, only passed to the create call. */
  base: string;
  /** File holding the one-line PR/MR title. */
  titleFile: string;
  /** File holding the PR/MR body. */
  bodyFile: string;
  /** Run the merge check after create-or-update. */
  mergeCheck: boolean;
};

/** The one JSON line on stdout; absent values stay undefined so JSON.stringify drops them. */
type Result = {
  /** The outcome. */
  status: "created" | "updated" | "blocked";
  /** PR/MR URL, once known. */
  url?: string;
  /** The detected platform, once known. */
  platform?: Platform;
  /** PR number / MR iid as a string, once known. */
  prId?: string;
  /** The merge-check outcome (`unknown` without --merge-check); only on created/updated. */
  mergeState?: MergeState;
  /** The failure reason; only on blocked. */
  detail?: string;
};

/** What is known so far; a blocked line keeps url, platform and prId. */
const result: Result = { status: "blocked" };

/** The last step that finished, named in the deadline detail. */
let lastStep: Step = "none";

/** The process exit code: 0 created/updated, 1 blocked, 64 usage error. */
let exitCode = 1;

/**
 * Parses the command line; flags may stand anywhere among the two positionals.
 *
 * @param argv - The arguments after the script path.
 * @returns The parsed arguments.
 * @throws {@link UsageError} with the usage line for a wrong positional count, a missing, empty or repeated flag value,
 * an unknown flag, a branch or base that is empty or starts with `-`, or a branch equal to the base.
 */
function parseArgs(argv: string[]): Args {
  const positionals: string[] = [];
  const seen = new Set<string>();
  let titleFile = "";
  let bodyFile = "";
  let mergeCheck = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--title-file" || a === "--body-file" || a === "--merge-check") {
      if (seen.has(a)) throw new UsageError(USAGE);
      seen.add(a);
      if (a === "--merge-check") {
        mergeCheck = true;
        continue;
      }
      if (i + 1 >= argv.length || argv[i + 1] === "") throw new UsageError(USAGE);
      i++;
      if (a === "--title-file") titleFile = argv[i];
      else bodyFile = argv[i];
    } else if (a.startsWith("-")) {
      throw new UsageError(USAGE);
    } else {
      positionals.push(a);
    }
  }
  const [branch = "", base = ""] = positionals;
  if (positionals.length !== 2 || branch === "" || base === "" || branch === base || titleFile === "" || bodyFile === "") throw new UsageError(USAGE);
  return { branch, base, titleFile, bodyFile, mergeCheck };
}

/**
 * Reads the title: exactly one trailing `\n` or `\r\n` is stripped, the rest is used verbatim.
 *
 * @param path - The title file.
 * @returns The title.
 * @throws {@link UsageError} when the file is unreadable, the title is empty or spans more than one line.
 */
function readTitle(path: string): string {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (e) {
    throw new UsageError(`title file ${path}: unreadable`, { cause: e });
  }
  const title = raw.replace(/\r?\n$/, "");
  if (title === "") throw new UsageError("title is empty");
  if (/[\r\n]/.test(title)) throw new UsageError("title must be one line");
  return title;
}

/**
 * Reads the body file.
 *
 * @param path - The body file.
 * @returns Its content.
 * @throws {@link UsageError} when it is unreadable; {@link ShipError} when it is empty.
 */
function readBody(path: string): string {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (e) {
    throw new UsageError(`body file ${path}: unreadable`, { cause: e });
  }
  if (raw === "") throw new ShipError(`body file ${path} is empty`);
  return raw;
}

/**
 * Checks for a clean working tree and HEAD on the work branch.
 *
 * @param branch - The work branch.
 */
function preflight(branch: string): void {
  const st = run("git", ["status", "--porcelain"]);
  if (!st.ok) throw new ShipError(`git status failed: ${st.err}`);
  if (st.out !== "") throw new ShipError("working tree not clean; commit or stash first");
  const head = run("git", ["symbolic-ref", "--short", "-q", "HEAD"]);
  if (!head.ok) throw new ShipError(`HEAD is detached, expected ${branch}`);
  if (head.out !== branch) throw new ShipError(`HEAD is on ${head.out}, expected ${branch}`);
}

/**
 * Pushes the work branch to origin, never with force and without retry.
 *
 * @param branch - The work branch.
 */
function push(branch: string): void {
  const p = run("git", ["push", "-u", "origin", branch]);
  if (!p.ok) throw new ShipError(`git push -u origin ${branch} rejected: ${p.err}; not force-pushing`);
}

/**
 * Extracts the host of a remote URL: `scheme://[user@]host[:port]/...` or scp-style `[user@]host:path`.
 *
 * @param url - The origin URL.
 * @returns The host in lower case.
 */
function originHost(url: string): string {
  let host = "";
  if (url.includes("://")) {
    try {
      host = new URL(url).hostname;
    } catch {
      host = "";
    }
  } else {
    host = /^(?:[^@/]+@)?([^:/]+):/.exec(url)?.[1] ?? "";
  }
  if (host === "") throw new ShipError(`cannot tell the host of origin URL ${url}`);
  return host.toLowerCase();
}

/**
 * Names why an auth probe failed.
 *
 * @param r - The probe's outcome.
 * @returns `not found` for a missing program (`ENOENT`), else `is not authenticated`.
 */
function cliProblem(r: RunResult): "not found" | "is not authenticated" {
  return r.code === "ENOENT" ? "not found" : "is not authenticated";
}

/**
 * Decides the platform: github.com and gitlab.com by name, any other host by asking both CLIs.
 *
 * @param host - The origin host, lower case.
 * @returns The platform.
 */
function detectPlatform(host: string): Platform {
  if (host === "github.com") {
    const gh = run("gh", ["auth", "status", "--hostname", host]);
    if (gh.code === "ENOENT") throw new ShipError("gh not found: install the GitHub CLI, then run gh auth login");
    if (!gh.ok) throw new ShipError("gh is not authenticated: run gh auth login");
    return "github";
  }
  if (host === "gitlab.com") {
    const gl = run("glab", ["auth", "status", "--hostname", host]);
    if (gl.code === "ENOENT") throw new ShipError("glab not found: install the GitLab CLI, then run glab auth login --hostname gitlab.com");
    if (!gl.ok) throw new ShipError("glab is not authenticated: run glab auth login --hostname gitlab.com");
    return "gitlab";
  }
  const gh = run("gh", ["auth", "status", "--hostname", host]);
  const gl = run("glab", ["auth", "status", "--hostname", host]);
  if (gh.ok && gl.ok) throw new ShipError(`origin host ${host} is authenticated with both gh and glab; cannot tell the platform`);
  if (gh.ok) return "github";
  if (gl.ok) return "gitlab";
  throw new ShipError(`cannot tell the platform of origin host ${host}: gh ${cliProblem(gh)}, glab ${cliProblem(gl)}; run gh auth login --hostname ${host} (GitHub) or glab auth login --hostname ${host} (GitLab)`);
}

/**
 * Parses CLI output as a JSON object.
 *
 * @param out - The captured stdout.
 * @returns The object, or an empty one when the output is not a JSON object.
 */
function parseObject(out: string): Record<string, unknown> {
  try {
    const v = JSON.parse(out) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * GitHub create-or-update: an OPEN PR gets its title and body patched, none (or MERGED/CLOSED) gets a new PR.
 * Sets `result.url` and `result.prId`.
 *
 * @param host - The origin host (the PATCH's `--hostname`).
 * @param a - The parsed arguments.
 * @param title - The PR title.
 * @returns Created or updated.
 */
function githubCreateOrUpdate(host: string, a: Args, title: string): "created" | "updated" {
  const view = run("gh", ["pr", "view", a.branch, "--json", "number,state,url"]);
  if (view.ok) {
    const doc = parseObject(view.out);
    const state = doc.state;
    if (state === "OPEN") {
      const n = doc.number;
      const url = doc.url;
      if (typeof n !== "number" || typeof url !== "string") throw new ShipError(`gh pr view ${a.branch} printed no PR number or url`);
      result.url = url;
      result.prId = String(n);
      const patch = run("gh", ["api", "--hostname", host, "-X", "PATCH", `repos/{owner}/{repo}/pulls/${n}`, "-f", `title=${title}`, "-F", `body=@${a.bodyFile}`]);
      if (!patch.ok) throw new ShipError(`gh api PATCH pulls/${n} failed: ${patch.err}`);
      return "updated";
    }
    if (state !== "MERGED" && state !== "CLOSED") throw new ShipError(`gh pr view ${a.branch} failed: unexpected state ${String(state)}`);
  } else if (!/no (open )?pull requests? found/i.test(view.err)) {
    throw new ShipError(`gh pr view ${a.branch} failed: ${view.err}`);
  }
  const create = run("gh", ["pr", "create", `--base=${a.base}`, `--title=${title}`, `--body-file=${a.bodyFile}`]);
  if (!create.ok) throw new ShipError(`gh pr create failed: ${create.err}`);
  const m = create.out
    .split("\n")
    .map((l) => l.trim())
    .reverse()
    .map((l) => /^https?:\/\/\S+\/pull\/(\d+)$/.exec(l))
    .find((x) => x !== null);
  if (!m) throw new ShipError("gh pr create printed no PR URL");
  result.url = m[0];
  result.prId = m[1];
  return "created";
}

/**
 * GitLab create-or-update: an opened MR for the branch gets title and description updated, none gets a new MR.
 * Sets `result.url` and `result.prId`.
 *
 * @param a - The parsed arguments.
 * @param title - The MR title.
 * @param body - The body file content (trailing newlines are stripped for the description).
 * @returns Created or updated.
 */
function gitlabCreateOrUpdate(a: Args, title: string, body: string): "created" | "updated" {
  const lookup = run("glab", ["api", `projects/:id/merge_requests?source_branch=${encodeURIComponent(a.branch)}&state=opened`]);
  let list: unknown;
  try {
    list = JSON.parse(lookup.out) as unknown;
  } catch {
    list = undefined;
  }
  if (!lookup.ok || !Array.isArray(list)) throw new ShipError(`glab api merge_requests lookup failed: ${lookup.err || "output is not a JSON array"}`);
  const description = body.replace(/\n+$/, "");
  if (list.length > 0) {
    const first: unknown = list[0];
    const mr: Record<string, unknown> = typeof first === "object" && first !== null ? (first as Record<string, unknown>) : {};
    const iid = mr.iid;
    const url = mr.web_url;
    if (typeof iid !== "number" || typeof url !== "string") throw new ShipError("glab api merge_requests lookup printed no iid or web_url");
    result.url = url;
    result.prId = String(iid);
    const update = run("glab", ["mr", "update", String(iid), `--title=${title}`, `--description=${description}`]);
    if (!update.ok) throw new ShipError(`glab mr update ${iid} failed: ${update.err}`);
    return "updated";
  }
  const create = run("glab", ["mr", "create", `--target-branch=${a.base}`, `--title=${title}`, `--description=${description}`, "--yes"]);
  if (!create.ok) throw new ShipError(`glab mr create failed: ${create.err}`);
  const m = /https?:\/\/\S+\/-\/merge_requests\/(\d+)/.exec(create.out);
  if (!m) throw new ShipError("glab mr create printed no MR URL");
  result.url = m[0];
  result.prId = m[1];
  return "created";
}

/**
 * Runs the steps in order, filling {@link result} and {@link lastStep}.
 *
 * @param argv - The arguments after the script path.
 * @returns Created or updated.
 */
function main(argv: string[]): "created" | "updated" {
  const a = parseArgs(argv);
  const title = readTitle(a.titleFile);
  const body = readBody(a.bodyFile);
  lastStep = "inputs";
  preflight(a.branch);
  lastStep = "preflight";
  push(a.branch);
  lastStep = "push";
  const origin = run("git", ["remote", "get-url", "origin"]);
  if (!origin.ok || origin.out === "") throw new ShipError("no origin remote");
  const host = originHost(origin.out);
  const platform = detectPlatform(host);
  result.platform = platform;
  lastStep = "platform";
  const action = platform === "github" ? githubCreateOrUpdate(host, a, title) : gitlabCreateOrUpdate(a, title, body);
  lastStep = "create-or-update";
  if (a.mergeCheck) {
    result.mergeState = ensureMergeable(platform, a.branch, a.base, result.prId ?? "");
    lastStep = "merge-check";
  } else {
    result.mergeState = "unknown";
  }
  return action;
}

try {
  setDeadline(Date.now() + DEADLINE_MS);
  result.status = main(process.argv.slice(2));
  exitCode = 0;
} catch (e) {
  let msg: string;
  if (e instanceof UsageError) {
    msg = e.message;
    exitCode = 64;
    process.stderr.write(`${msg}\n`);
  } else if (e instanceof DeadlineError) {
    msg = `ship-pr deadline of ${DEADLINE_MS / 1000} s reached; last finished step: ${lastStep}`;
  } else if (e instanceof ShipError) {
    msg = e.message;
  } else {
    msg = `internal error: ${e instanceof Error ? e.message : String(e)}`;
  }
  result.status = "blocked";
  result.detail = result.url === undefined ? msg : `${msg} (PR/MR: ${result.url})`;
}
process.stdout.write(`${JSON.stringify(result)}\n`);
process.exitCode = exitCode;
