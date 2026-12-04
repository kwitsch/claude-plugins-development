#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { DeadlineError, ensureMergeable, run, setDeadline, ShipError } from "./mergeable.js";
import type { MergeState, Platform, RunResult } from "./mergeable.js";

const USAGE = "usage: ship-pr.mjs <branch> <base> --title-file <path> --body-file <path> [--merge-check]";

const DEADLINE_MS = 540_000;

class UsageError extends ShipError {}

type Step = "none" | "inputs" | "preflight" | "push" | "platform" | "create-or-update" | "merge-check";

type Args = {
  branch: string;
  base: string;
  titleFile: string;
  bodyFile: string;
  mergeCheck: boolean;
};

type Result = {
  status: "created" | "updated" | "blocked";
  url?: string;
  platform?: Platform;
  prId?: string;
  mergeState?: MergeState;
  detail?: string;
};

const result: Result = { status: "blocked" };

let lastStep: Step = "none";

let exitCode = 1;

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

function why(r: RunResult): string {
  return r.err || r.code || "no output";
}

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

  const head = run("git", ["symbolic-ref", "-q", "HEAD"]);

  if (!head.ok) {
    throw new ShipError(`HEAD is detached, expected ${branch}`);
  }

  if (head.out !== `refs/heads/${branch}`) {
    throw new ShipError(`HEAD is on ${head.out.replace(/^refs\/heads\//, "")}, expected ${branch}`);
  }
}

function push(branch: string): void {
  const p = run("git", ["push", "-u", "origin", `refs/heads/${branch}:refs/heads/${branch}`]);

  if (!p.ok) {
    throw new ShipError(`git push failed: ${why(p)}; not force-pushing`);
  }
}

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

const CLIS: ReadonlyArray<{ cli: string; platform: Platform; name: string; login: string }> = [
  { cli: "gh", platform: "github", name: "GitHub CLI", login: "gh auth login" },
  { cli: "glab", platform: "gitlab", name: "GitLab CLI", login: "glab auth login --hostname gitlab.com" },
];

function detectPlatform(host: string): Platform {
  const probe = (c: (typeof CLIS)[number]) => {
    const r = run(c.cli, ["auth", "status", "--hostname", host]);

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

function parseObject(out: string): Record<string, unknown> {
  try {
    const v = JSON.parse(out) as unknown;

    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

let keptBase: string | undefined;

function keepBase(existing: unknown, passed: string): void {
  if (typeof existing !== "string" || existing === "" || existing === passed) {
    return;
  }

  keptBase = existing;

  result.detail = `existing PR/MR targets ${existing}, not ${passed}; kept its base`;
}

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
