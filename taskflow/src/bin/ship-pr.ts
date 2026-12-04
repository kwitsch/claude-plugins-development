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
  /** The failure reason on blocked; on created/updated only a note that an existing PR/MR keeps a different base. */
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
function parseArgs(argv: Array<string>): Args {
  const positionals: Array<string> = [];
  const seen = new Set<string>();
  let titleFile = "";
  let bodyFile = "";
  let mergeCheck = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];

    if (a === "--title-file" || a === "--body-file" || a === "--merge-check") {
      if (seen.has(a)) {
        throw new UsageError(USAGE);
      }

      seen.add(a);

      if (a === "--merge-check") {
        mergeCheck = true;

        continue;
      }

      if (i + 1 >= argv.length || argv[i + 1] === "") {
        throw new UsageError(USAGE);
      }

      i++;

      if (a === "--title-file") {
        titleFile = argv[i];
      } else {
        bodyFile = argv[i];
      }
    } else if (a.startsWith("-")) {
      throw new UsageError(USAGE);
    } else {
      positionals.push(a);
    }
  }

  const [branch = "", base = ""] = positionals;

  if (positionals.length !== 2 || branch === "" || base === "" || branch === base || titleFile === "" || bodyFile === "") {
    throw new UsageError(USAGE);
  }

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
  } catch (error) {
    throw new UsageError(`title file ${path}: unreadable`, { cause: error });
  }

  const title = raw.replace(/\r?\n$/, "");

  if (title === "") {
    throw new UsageError("title is empty");
  }

  if (/[\r\n]/.test(title)) {
    throw new UsageError("title must be one line");
  }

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
  } catch (error) {
    throw new UsageError(`body file ${path}: unreadable`, { cause: error });
  }

  if (raw === "") {
    throw new ShipError(`body file ${path} is empty`);
  }

  return raw;
}

/**
 * The reason text of a failed spawn: its stderr, else its spawn error code.
 *
 * @param r - The failed run.
 * @returns A non-empty reason.
 */
function why(r: RunResult): string {
  return r.err || r.code || "no output";
}

/**
 * Checks for a clean working tree and HEAD on the work branch.
 *
 * @param branch - The work branch.
 */
function preflight(branch: string): void {
  if (/^[0-9]+$/.test(branch)) {
    throw new ShipError(`branch name ${branch} is all digits; gh pr view would read it as a PR number`);
  }

  const st = run("git", ["status", "--porcelain"]);

  if (!st.ok) {
    throw new ShipError(`git status failed: ${why(st)}`);
  }

  if (st.out !== "") {
    throw new ShipError("working tree not clean; commit or stash first");
  }

  // the full ref: --short prints heads/<branch> when a tag has the same name
  const head = run("git", ["symbolic-ref", "-q", "HEAD"]);

  if (!head.ok) {
    throw new ShipError(`HEAD is detached, expected ${branch}`);
  }

  if (head.out !== `refs/heads/${branch}`) {
    throw new ShipError(`HEAD is on ${head.out.replace(/^refs\/heads\//, "")}, expected ${branch}`);
  }
}

/**
 * Pushes the work branch to origin, never with force and without retry.
 *
 * @param branch - The work branch.
 */
function push(branch: string): void {
  // full refspec: a bare name is ambiguous when a tag has the same name
  const p = run("git", ["push", "-u", "origin", `refs/heads/${branch}:refs/heads/${branch}`]);

  if (!p.ok) {
    throw new ShipError(`git push failed: ${why(p)}; not force-pushing`);
  }
}

/**
 * Extracts the host of a remote URL: `scheme://[user@]host[:port]/...` or scp-style `[user@]host:path`. For an ssh or
 * scp-style URL whose host is not github.com/gitlab.com, an ssh alias is resolved: the two known ssh-only names by
 * name, any other host through `ssh -G` (kept as written when ssh is missing or prints no hostname).
 *
 * @param url - The origin URL.
 * @returns The host in lower case.
 */
function originHost(url: string): string {
  let host: string;
  let ssh = false;

  if (url.includes("://")) {
    try {
      const u = new URL(url);

      host = u.hostname;

      ssh = u.protocol.includes("ssh");
    } catch {
      host = "";
    }
  } else {
    host = /^(?:[^@/]+@)?([^:/]+):/.exec(url)?.[1] ?? "";

    ssh = true;
  }

  if (host === "") {
    throw new ShipError(`cannot tell the host of origin URL ${url}`);
  }

  host = host.toLowerCase();

  const web = (h: string) => (h === "ssh.github.com" ? "github.com" : h === "altssh.gitlab.com" ? "gitlab.com" : h);

  host = web(host);

  if (!ssh || host === "github.com" || host === "gitlab.com") {
    return host;
  }

  const g = run("ssh", ["-G", "--", host]);
  const resolved = g.ok ? /^hostname (\S+)$/m.exec(g.out)?.[1] : undefined;

  return resolved ? web(resolved.toLowerCase()) : host;
}

/**
 * The platform CLIs probed for auth: program, platform, name for the install hint, login command for a named host.
 */
const CLIS: ReadonlyArray<{ cli: string; platform: Platform; name: string; login: string }> = [
  { cli: "gh", platform: "github", name: "GitHub CLI", login: "gh auth login" },
  { cli: "glab", platform: "gitlab", name: "GitLab CLI", login: "glab auth login --hostname gitlab.com" },
];

/**
 * Decides the platform: github.com and gitlab.com by name, any other host by asking both CLIs.
 *
 * @param host - The origin host, lower case.
 * @returns The platform.
 */
function detectPlatform(host: string): Platform {
  const probe = (c: (typeof CLIS)[number]) => {
    const r = run(c.cli, ["auth", "status", "--hostname", host]);

    // gh exits 1 when any account of the host has issues; retry for the active account (an older gh rejects the flag)
    if (c.cli === "gh" && !r.ok && r.code === undefined) {
      const active = run("gh", ["auth", "status", "--active", "--hostname", host]);

      if (active.ok) {
        return { ...c, r: active };
      }
    }

    return { ...c, r };
  };

  const named = CLIS.find((c) => host === (c.platform === "github" ? "github.com" : "gitlab.com"));

  if (named) {
    const p = probe(named);

    if (p.r.code === "ENOENT") {
      throw new ShipError(`${p.cli} not found: install the ${p.name}, then run ${p.login}`);
    }

    if (p.r.code === "ETIMEDOUT") {
      throw new ShipError(`${p.cli} auth status timed out`);
    }

    if (!p.r.ok) {
      throw new ShipError(`${p.cli} is not authenticated: run ${p.login}`);
    }

    return p.platform;
  }

  const probes = CLIS.map(probe);
  const ok = probes.filter((p) => p.r.ok);

  if (ok.length > 1) {
    throw new ShipError(`origin host ${host} is authenticated with both gh and glab; cannot tell the platform`);
  }

  if (ok[0]) {
    return ok[0].platform;
  }

  const why = probes.map((p) => `${p.cli} ${p.r.code === "ENOENT" ? "not found" : p.r.code === "ETIMEDOUT" ? "timed out" : "is not authenticated"}`).join(", ");

  throw new ShipError(`cannot tell the platform of origin host ${host}: ${why}; run gh auth login --hostname ${host} (GitHub) or glab auth login --hostname ${host} (GitLab)`);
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

/** The base an existing PR/MR targets when it differs from the passed one; the merge check runs against it. */
let keptBase: string | undefined;

/**
 * Notes the base of an existing PR/MR; a differing one is kept (never retargeted) and named in the result detail.
 *
 * @param existing - The base the PR/MR reports (`baseRefName` / `target_branch`); anything but a non-empty string means the passed base.
 * @param passed - The base passed on the command line.
 */
function keepBase(existing: unknown, passed: string): void {
  if (typeof existing !== "string" || existing === "" || existing === passed) {
    return;
  }

  keptBase = existing;

  result.detail = `existing PR/MR targets ${existing}, not ${passed}; kept its base`;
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
  const view = run("gh", ["pr", "view", a.branch, "--json", "number,state,url,baseRefName"]);

  if (view.ok) {
    const doc = parseObject(view.out);
    const state = doc.state;

    if (state === "OPEN") {
      const n = doc.number;
      const url = doc.url;

      if (typeof n !== "number" || typeof url !== "string") {
        throw new ShipError(`gh pr view ${a.branch} printed no PR number or url`);
      }

      result.url = url;
      result.prId = String(n);

      keepBase(doc.baseRefName, a.base);

      const patch = run("gh", ["api", "--hostname", host, "-X", "PATCH", `repos/{owner}/{repo}/pulls/${n}`, "-f", `title=${title}`, "-F", `body=@${a.bodyFile}`]);

      if (!patch.ok) {
        throw new ShipError(`gh api PATCH pulls/${n} failed: ${why(patch)}`);
      }

      return "updated";
    }

    if (state !== "MERGED" && state !== "CLOSED") {
      throw new ShipError(`gh pr view ${a.branch} failed: unexpected state ${String(state)}`);
    }
  } else if (!/no (open )?pull requests? found/i.test(view.err)) {
    throw new ShipError(`gh pr view ${a.branch} failed: ${why(view)}`);
  }

  const create = run("gh", ["pr", "create", `--base=${a.base}`, `--title=${title}`, `--body-file=${a.bodyFile}`]);

  if (!create.ok) {
    throw new ShipError(`gh pr create failed: ${why(create)}`);
  }

  const m = create.out
    .split("\n")
    .map((l) => l.trim())
    .reverse()
    .map((l) => /^https?:\/\/\S+\/pull\/(\d+)$/.exec(l))
    .find((x) => x !== null);

  if (!m) {
    throw new ShipError("gh pr create printed no PR URL");
  }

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

  if (!lookup.ok || !Array.isArray(list)) {
    throw new ShipError(`glab api merge_requests lookup failed: ${lookup.err || lookup.code || "output is not a JSON array"}`);
  }

  const description = body.replace(/\n+$/, "");

  // a fork's MR with the same source branch name is not ours; an MR lacking either id counts as same-project
  const own = (list as Array<unknown>).filter((m) => {
    const o = typeof m === "object" && m !== null ? (m as Record<string, unknown>) : {};

    return o.source_project_id === undefined || o.target_project_id === undefined || o.source_project_id === o.target_project_id;
  });

  if (own.length > 0) {
    const first: unknown = own[0];
    const mr: Record<string, unknown> = typeof first === "object" && first !== null ? (first as Record<string, unknown>) : {};

    keepBase(mr.target_branch, a.base);

    const iid = mr.iid;
    const url = mr.web_url;

    if (typeof iid !== "number" || typeof url !== "string") {
      throw new ShipError("glab api merge_requests lookup printed no iid or web_url");
    }

    result.url = url;
    result.prId = String(iid);

    const update = run("glab", ["mr", "update", String(iid), `--title=${title}`, `--description=${description}`]);

    if (!update.ok) {
      throw new ShipError(`glab mr update ${iid} failed: ${why(update)}`);
    }

    return "updated";
  }

  const create = run("glab", ["mr", "create", `--target-branch=${a.base}`, `--title=${title}`, `--description=${description}`, "--yes"]);

  if (!create.ok) {
    throw new ShipError(`glab mr create failed: ${why(create)}`);
  }

  const m = /https?:\/\/\S+\/-\/merge_requests\/(\d+)/.exec(create.out);

  if (!m) {
    throw new ShipError("glab mr create printed no MR URL");
  }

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
function main(argv: Array<string>): "created" | "updated" {
  const a = parseArgs(argv);
  const title = readTitle(a.titleFile);
  const body = readBody(a.bodyFile);

  lastStep = "inputs";

  preflight(a.branch);

  lastStep = "preflight";

  push(a.branch);

  lastStep = "push";

  const origin = run("git", ["remote", "get-url", "origin"]);

  if (!origin.ok || origin.out === "") {
    throw new ShipError("no origin remote");
  }

  const host = originHost(origin.out);
  const platform = detectPlatform(host);

  result.platform = platform;

  lastStep = "platform";

  const action = platform === "github" ? githubCreateOrUpdate(host, a, title) : gitlabCreateOrUpdate(a, title, body);

  lastStep = "create-or-update";

  if (a.mergeCheck) {
    result.mergeState = ensureMergeable(platform, a.branch, keptBase ?? a.base, result.prId ?? "");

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
} catch (error) {
  let msg: string;

  if (error instanceof UsageError) {
    msg = error.message;

    exitCode = 64;

    process.stderr.write(`${msg}\n`);
  } else if (error instanceof DeadlineError) {
    msg = `ship-pr deadline of ${DEADLINE_MS / 1000} s reached; last finished step: ${lastStep}${error.note === undefined ? "" : `; ${error.note}`}`;
  } else if (error instanceof ShipError) {
    msg = error.message;
  } else {
    msg = `internal error: ${error instanceof Error ? error.message : String(error)}`;
  }

  result.status = "blocked";
  result.detail = result.url === undefined ? msg : `${msg} (PR/MR: ${result.url})`;
}

process.stdout.write(`${JSON.stringify(result)}\n`);

process.exitCode = exitCode;
