// Process tests of the built plugin/bin/ship-pr.mjs: one JSON line on stdout for every exit, exit codes 0/1/64, the
// create-or-update calls and the hard limits. No network and no real gh/glab: PATH is a temp dir holding only bash
// stubs (absolute #!/bin/bash shebang, bash builtins only, a NUL-separated call log in $TMPDIR) and a `git` symlink;
// origin's fetch URL names the platform host while its push URL is a local bare repo.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";

/** The plugin package directory (`taskflow/`). */
const PKG = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The built script under test. */
const SCRIPT = join(PKG, "plugin", "bin", "ship-pr.mjs");

/** The bin sources (scanned for forbidden command text). */
const SRC = join(PKG, "src", "bin");

/** The usage line on stderr and in the blocked detail of every argument error. */
const USAGE = "usage: ship-pr.mjs <branch> <base> --title-file <path> --body-file <path> [--merge-check]";

/** A github.com origin URL. */
const GH_URL = "https://github.com/acme/repo.git";

/** The PR URL the gh stub prints on create. */
const PR_URL = "https://github.com/acme/repo/pull/7";

/** The MR URL the glab stub prints on create. */
const MR_URL = "https://gitlab.example.com/acme/repo/-/merge_requests/3";

/** The PR/MR body file content. */
const BODY = "Body line 1\n\nBody line 2\n\n";

/** The body as GitLab's description: trailing newlines stripped. */
const DESCRIPTION = "Body line 1\n\nBody line 2";

/** A clean GitHub merge state. */
const CLEAN = "{\"mergeable\":\"MERGEABLE\",\"mergeStateStatus\":\"CLEAN\"}";

/** gh's answer when the branch has no PR: its own stderr text and exit 1. */
const NO_PR = "echo 'no pull requests found for branch \"feature\"' >&2; exit 1";

/** Throwaway directories, removed after each test. */
const made: string[] = [];

afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A per-test sandbox: `tmp` is the script's TMPDIR, `bin` its whole PATH, `work` its cwd. */
type Sandbox = { tmp: string; bin: string; home: string; origin: string; work: string; body: string; titleFile: string };

/** Canned answers of the gh stub. */
type GhStub = {
  /** Exit code of `gh auth status` (default 0). */
  auth?: number;
  /** Exit code of `gh auth status --active ...` (default: that of `auth`, like an older gh without the flag). */
  authActive?: number;
  /** Bash commands answering `gh pr view <branch> --json number,state,url,baseRefName` (default: no PR found). */
  view?: string;
  /** JSON printed for `gh pr view <id> --json mergeable,mergeStateStatus` (default clean). */
  merge?: string;
  /** URL printed by `gh pr create` (default PR_URL). */
  createUrl?: string;
};

/** Canned answers of the glab stub. */
type GlabStub = {
  /** Exit code of `glab auth status` (default 0). */
  auth?: number;
  /** JSON printed for the merge-request lookup (default `[]`). */
  lookup?: string;
};

/**
 * Finds a program on the test runner's PATH.
 *
 * @param tool - Program name.
 * @returns Its path, or undefined.
 */
function which(tool: string): string | undefined {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const p = join(dir, tool);
    if (dir && existsSync(p)) return p;
  }
  return undefined;
}

/**
 * Runs git for a fixture with the sandbox HOME and without inherited GIT_* variables.
 *
 * @param cwd - Working directory.
 * @param home - HOME for git's global config.
 * @param args - git arguments.
 * @returns git's stdout.
 */
function git(cwd: string, home: string, ...args: string[]): string {
  const env: Record<string, string> = { HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith("GIT_") && k !== "HOME" && v !== undefined) env[k] = v;
  return execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

/**
 * Creates a sandbox: a bare origin, a clone on `feature` one commit ahead of `main`, origin's fetch URL set to the
 * platform URL and its push URL to the bare repo, plus the body and title files outside the clone.
 *
 * @param originUrl - The URL `git remote get-url origin` reports.
 * @returns The sandbox paths.
 */
function sandbox(originUrl: string): Sandbox {
  const gitPath = which("git");
  if (gitPath === undefined) throw new Error("git is not on the test runner's PATH");
  const tmp = mkdtempSync(join(tmpdir(), "tf-ship-pr-"));
  made.push(tmp);
  const bin = join(tmp, "bin");
  const home = join(tmp, "home");
  mkdirSync(bin);
  mkdirSync(home);
  symlinkSync(gitPath, join(bin, "git"));
  const origin = join(tmp, "origin.git");
  const work = join(tmp, "work");
  git(tmp, home, "init", "-q", "--bare", origin);
  git(tmp, home, "clone", "-q", origin, work);
  const g = (...args: string[]): string => git(work, home, ...args);
  g("config", "user.email", "t@t");
  g("config", "user.name", "t");
  writeFileSync(join(work, "f.txt"), "base\n");
  g("add", "f.txt");
  g("commit", "-qm", "init");
  g("branch", "-M", "main");
  g("push", "-q", "origin", "main");
  g("checkout", "-q", "-b", "feature");
  writeFileSync(join(work, "f.txt"), "feature-change\n");
  g("commit", "-qam", "feature");
  g("remote", "set-url", "origin", originUrl);
  g("remote", "set-url", "--push", "origin", origin);
  const body = join(tmp, "pr-body.md");
  writeFileSync(body, BODY);
  const titleFile = `${body}.title`;
  writeFileSync(titleFile, "Add feature\n");
  return { tmp, bin, home, origin, work, body, titleFile };
}

/**
 * Drops an executable bash stub onto the sandbox PATH; every call appends its arguments NUL-separated, followed by a
 * `\x1e` record, to `$TMPDIR/<name>-calls`.
 *
 * @param sb - The sandbox.
 * @param name - Command name.
 * @param body - Bash script body (builtins only: PATH holds no other tools).
 */
function stub(sb: Sandbox, name: string, body: string): void {
  const f = join(sb.bin, name);
  writeFileSync(f, `#!/bin/bash\nprintf '%s\\0' "$@" >> "$TMPDIR/${name}-calls"\nprintf '\\036\\0' >> "$TMPDIR/${name}-calls"\n${body}\n`);
  chmodSync(f, 0o755);
}

/**
 * Installs the gh stub. `auth status` and `api` print extra stdout text, proving child output is captured.
 *
 * @param sb - The sandbox.
 * @param o - Canned answers.
 */
function ghStub(sb: Sandbox, o: GhStub = {}): void {
  stub(
    sb,
    "gh",
    [
      `if [ "$1" = "auth" ] && [ "$2" = "status" ]; then echo "gh auth noise on stdout"; if [ "$3" = "--active" ]; then exit ${o.authActive ?? o.auth ?? 0}; fi; exit ${o.auth ?? 0}; fi`,
      `if [ "$1" = "pr" ] && [ "$2" = "view" ] && [ "$5" = "number,state,url,baseRefName" ]; then ${o.view ?? NO_PR}; fi`,
      `if [ "$1" = "pr" ] && [ "$2" = "view" ] && [ "$5" = "mergeable,mergeStateStatus" ]; then echo '${o.merge ?? CLEAN}'; exit 0; fi`,
      `if [ "$1" = "pr" ] && [ "$2" = "create" ]; then echo "Creating pull request noise"; echo '${o.createUrl ?? PR_URL}'; exit 0; fi`,
      `if [ "$1" = "pr" ] && [ "$2" = "update-branch" ]; then echo "boom" >&2; exit 1; fi`,
      `if [ "$1" = "api" ]; then echo '{"noise":"patch response"}'; exit 0; fi`,
      `echo "unexpected gh call" >&2; exit 99`,
    ].join("\n"),
  );
}

/**
 * Installs the glab stub. `auth status`, `mr create` and `mr update` print extra stdout text.
 *
 * @param sb - The sandbox.
 * @param o - Canned answers.
 */
function glabStub(sb: Sandbox, o: GlabStub = {}): void {
  stub(
    sb,
    "glab",
    [
      `if [ "$1" = "auth" ] && [ "$2" = "status" ]; then echo "glab auth noise on stdout"; exit ${o.auth ?? 0}; fi`,
      `if [ "$1" = "api" ]; then echo '${o.lookup ?? "[]"}'; exit 0; fi`,
      `if [ "$1" = "mr" ] && [ "$2" = "create" ]; then echo "Creating merge request noise"; echo '${MR_URL}'; exit 0; fi`,
      `if [ "$1" = "mr" ] && [ "$2" = "update" ]; then echo "glab update noise"; exit 0; fi`,
      `echo "unexpected glab call" >&2; exit 99`,
    ].join("\n"),
  );
}

/**
 * Reads a stub's call log.
 *
 * @param sb - The sandbox.
 * @param name - Command name.
 * @returns One argument array per call, in call order; empty when the stub was never called.
 */
function calls(sb: Sandbox, name: string): string[][] {
  const f = join(sb.tmp, `${name}-calls`);
  if (!existsSync(f)) return [];
  const out: string[][] = [];
  let cur: string[] = [];
  for (const part of readFileSync(f, "utf8").split("\0").slice(0, -1)) {
    if (part === "\x1e") {
      out.push(cur);
      cur = [];
    } else {
      cur.push(part);
    }
  }
  return out;
}

/**
 * Runs the built script in the clone with the isolated environment.
 *
 * @param sb - The sandbox.
 * @param args - Script arguments.
 * @returns Exit status and output.
 */
function shipPr(sb: Sandbox, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: sb.work,
    encoding: "utf8",
    env: { PATH: sb.bin, HOME: sb.home, TMPDIR: sb.tmp, GIT_CONFIG_NOSYSTEM: "1", SHIP_MERGE_POLL_INTERVAL: "0", SHIP_MERGE_POLL_RETRIES: "2" },
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/**
 * Asserts stdout is exactly one line and parses it.
 *
 * @param stdout - The script's stdout.
 * @returns The parsed JSON object.
 */
function oneLine(stdout: string): Record<string, unknown> {
  expect(stdout.endsWith("\n")).toBe(true);
  expect(stdout.split("\n")).toHaveLength(2);
  return JSON.parse(stdout) as Record<string, unknown>;
}

/**
 * The standard arguments: branch `feature`, base `main`, the sandbox's title and body files.
 *
 * @param sb - The sandbox.
 * @returns The argument list.
 */
function std(sb: Sandbox): string[] {
  return ["feature", "main", "--title-file", sb.titleFile, "--body-file", sb.body];
}

/**
 * Reads the bare origin's `feature` ref.
 *
 * @param sb - The sandbox.
 * @returns The commit hash, or "" when the branch does not exist there.
 */
function bareFeature(sb: Sandbox): string {
  return git(sb.origin, sb.home, "for-each-ref", "--format=%(objectname)", "refs/heads/feature").trim();
}

describe("ship-pr.mjs preflight and push", () => {
  test("dirty tree → exit 1, blocked, nothing pushed", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb);
    writeFileSync(join(sb.work, "stray.txt"), "x\n");
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(1);
    const res = oneLine(r.stdout);
    expect(res.status).toBe("blocked");
    expect(res.detail).toContain("not clean");
    expect(bareFeature(sb)).toBe("");
    expect(calls(sb, "gh")).toEqual([]);
  });

  test("HEAD on another branch → blocked naming the expected branch", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb);
    git(sb.work, sb.home, "checkout", "-q", "-b", "other");
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(1);
    const res = oneLine(r.stdout);
    expect(res.status).toBe("blocked");
    expect(res.detail).toContain("HEAD is on other, expected feature");
  });

  test("rejected push → blocked, not forced, no gh call", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb);
    const other = join(sb.tmp, "other");
    git(sb.tmp, sb.home, "clone", "-q", sb.origin, other);
    const o = (...args: string[]): string => git(other, sb.home, ...args);
    o("config", "user.email", "t@t");
    o("config", "user.name", "t");
    o("checkout", "-q", "-b", "feature");
    writeFileSync(join(other, "g.txt"), "other\n");
    o("add", "g.txt");
    o("commit", "-qm", "other side");
    o("push", "-q", "origin", "feature");
    const before = bareFeature(sb);
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(1);
    const res = oneLine(r.stdout);
    expect(res.status).toBe("blocked");
    expect(res.detail).toContain("git push failed");
    expect(res.detail).toContain("not force-pushing");
    expect(bareFeature(sb)).toBe(before);
    expect(calls(sb, "gh")).toEqual([]);
  });
});

describe("ship-pr.mjs preflight edge cases", () => {
  test("a tag with the branch's name does not block: HEAD is still on the branch, the branch is pushed", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb);
    git(sb.work, sb.home, "tag", "feature");
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout).status).toBe("created");
    expect(bareFeature(sb)).toBe(git(sb.work, sb.home, "rev-parse", "refs/heads/feature").trim());
  });

  test("an all-digit branch name is blocked before the push", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb);
    const r = shipPr(sb, ["123", "main", "--title-file", sb.titleFile, "--body-file", sb.body]);
    expect(r.status).toBe(1);
    const res = oneLine(r.stdout);
    expect(res.status).toBe("blocked");
    expect(res.detail).toContain("all digits");
    expect(calls(sb, "gh")).toEqual([]);
    expect(bareFeature(sb)).toBe("");
  });
});

describe("ship-pr.mjs ssh host aliases", () => {
  test("scp-style alias: resolved through ssh -G, then the named github.com probe", () => {
    const sb = sandbox("git@github-work:acme/repo.git");
    ghStub(sb);
    stub(sb, "ssh", "echo 'user git'; echo 'hostname github.com'");
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout).platform).toBe("github");
    expect(calls(sb, "ssh")).toEqual([["-G", "--", "github-work"]]);
    expect(calls(sb, "gh")).toContainEqual(["auth", "status", "--hostname", "github.com"]);
  });

  test("an alias resolving to ssh.github.com maps to github.com", () => {
    const sb = sandbox("git@github-work:acme/repo.git");
    ghStub(sb);
    stub(sb, "ssh", "echo 'hostname ssh.github.com'");
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout).platform).toBe("github");
    expect(calls(sb, "gh")).toContainEqual(["auth", "status", "--hostname", "github.com"]);
  });

  test("ssh.github.com maps to github.com by name, without ssh", () => {
    const sb = sandbox("ssh://git@ssh.github.com:443/acme/repo.git");
    ghStub(sb);
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(calls(sb, "gh")).toContainEqual(["auth", "status", "--hostname", "github.com"]);
  });

  test("an alias with no ssh on PATH keeps the host as written", () => {
    const sb = sandbox("git@git.example.org:acme/repo.git");
    ghStub(sb);
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(calls(sb, "gh")).toContainEqual(["auth", "status", "--hostname", "git.example.org"]);
  });
});

describe("ship-pr.mjs platform detection", () => {
  test("github.com, plain auth status fails but --active succeeds → proceeds", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb, { auth: 1, authActive: 0 });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    const gh = calls(sb, "gh");
    expect(gh).toContainEqual(["auth", "status", "--hostname", "github.com"]);
    expect(gh).toContainEqual(["auth", "status", "--active", "--hostname", "github.com"]);
  });

  test("github.com, both auth probes fail → not authenticated", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb, { auth: 1, authActive: 1 });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(1);
    expect(oneLine(r.stdout).detail).toContain("not authenticated");
    expect(calls(sb, "gh")).toContainEqual(["auth", "status", "--active", "--hostname", "github.com"]);
  });

  test("github.com without gh → blocked: gh not found", () => {
    const sb = sandbox(GH_URL);
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(1);
    const res = oneLine(r.stdout);
    expect(res.status).toBe("blocked");
    expect(res.detail).toContain("gh not found");
  });

  test("github.com with gh unauthenticated → blocked: not authenticated, not 'not found'", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb, { auth: 1 });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(1);
    const res = oneLine(r.stdout);
    expect(res.detail).toContain("not authenticated");
    expect(res.detail).not.toContain("not found");
    expect(calls(sb, "gh")).toContainEqual(["auth", "status", "--hostname", "github.com"]);
  });

  test("self-hosted host, gh authenticated, no glab → github, create path → created", () => {
    const sb = sandbox("https://git.example.org/acme/repo.git");
    ghStub(sb, { createUrl: "https://git.example.org/acme/repo/pull/7" });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout)).toEqual({ status: "created", url: "https://git.example.org/acme/repo/pull/7", platform: "github", prId: "7", mergeState: "unknown" });
    const gh = calls(sb, "gh");
    expect(gh).toContainEqual(["auth", "status", "--hostname", "git.example.org"]);
    expect(gh).toContainEqual(["pr", "create", "--base=main", "--title=Add feature", `--body-file=${sb.body}`]);
  });

  test("self-hosted host, gh unauthenticated, no glab → blocked naming the host, both states and both login commands", () => {
    const sb = sandbox("https://git.example.org/acme/repo.git");
    ghStub(sb, { auth: 1 });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(1);
    const res = oneLine(r.stdout);
    expect(res.status).toBe("blocked");
    for (const s of ["git.example.org", "gh is not authenticated", "glab not found", "gh auth login --hostname git.example.org", "glab auth login --hostname git.example.org"]) expect(res.detail).toContain(s);
  });

  test("self-hosted host, both gh and glab authenticated → blocked", () => {
    const sb = sandbox("https://git.example.org/acme/repo.git");
    ghStub(sb);
    glabStub(sb);
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(1);
    const res = oneLine(r.stdout);
    expect(res.status).toBe("blocked");
    expect(res.detail).toContain("authenticated with both gh and glab");
  });
});

describe("ship-pr.mjs create-or-update", () => {
  test("GitHub create: no PR → gh pr create → created, mergeState unknown without --merge-check", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb);
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout)).toEqual({ status: "created", url: PR_URL, platform: "github", prId: "7", mergeState: "unknown" });
    const gh = calls(sb, "gh");
    expect(gh).toContainEqual(["auth", "status", "--hostname", "github.com"]);
    expect(gh).toContainEqual(["pr", "view", "feature", "--json", "number,state,url,baseRefName"]);
    expect(gh).toContainEqual(["pr", "create", "--base=main", "--title=Add feature", `--body-file=${sb.body}`]);
    expect(gh.flat()).not.toContain("mergeable,mergeStateStatus");
    expect(calls(sb, "glab")).toEqual([]);
    expect(bareFeature(sb)).toBe(git(sb.work, sb.home, "rev-parse", "HEAD").trim());
  });

  test("GitHub update: OPEN PR → PATCH title and body file only → updated", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb, { view: `echo '{"number":7,"state":"OPEN","url":"${PR_URL}"}'; exit 0` });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout)).toEqual({ status: "updated", url: PR_URL, platform: "github", prId: "7", mergeState: "unknown" });
    const gh = calls(sb, "gh");
    expect(gh).toContainEqual(["api", "--hostname", "github.com", "-X", "PATCH", "repos/{owner}/{repo}/pulls/7", "-f", "title=Add feature", "-F", `body=@${sb.body}`]);
    expect(gh.some((c) => c[0] === "pr" && (c[1] === "edit" || c[1] === "create"))).toBe(false);
    expect(gh.flat().some((a) => a.startsWith("--base"))).toBe(false);
  });

  test("GitHub closed PR counts as none → gh pr create → created", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb, { view: "echo '{\"number\":5,\"state\":\"CLOSED\",\"url\":\"https://github.com/acme/repo/pull/5\"}'; exit 0" });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout)).toEqual({ status: "created", url: PR_URL, platform: "github", prId: "7", mergeState: "unknown" });
    expect(calls(sb, "gh")).toContainEqual(["pr", "create", "--base=main", "--title=Add feature", `--body-file=${sb.body}`]);
  });

  test("GitLab create: empty lookup → glab mr create → created", () => {
    const sb = sandbox("https://gitlab.example.com/acme/repo.git");
    glabStub(sb);
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout)).toEqual({ status: "created", url: MR_URL, platform: "gitlab", prId: "3", mergeState: "unknown" });
    const glab = calls(sb, "glab");
    expect(glab).toContainEqual(["auth", "status", "--hostname", "gitlab.example.com"]);
    expect(glab).toContainEqual(["api", "projects/:id/merge_requests?source_branch=feature&state=opened"]);
    expect(glab).toContainEqual(["mr", "create", "--target-branch=main", "--title=Add feature", `--description=${DESCRIPTION}`, "--yes"]);
  });

  test("GitLab update: open MR → glab mr update → updated", () => {
    const sb = sandbox("https://gitlab.example.com/acme/repo.git");
    glabStub(sb, { lookup: `[{"iid":3,"web_url":"${MR_URL}"}]` });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout)).toEqual({ status: "updated", url: MR_URL, platform: "gitlab", prId: "3", mergeState: "unknown" });
    const glab = calls(sb, "glab");
    expect(glab).toContainEqual(["mr", "update", "3", "--title=Add feature", `--description=${DESCRIPTION}`]);
    expect(glab.some((c) => c[0] === "mr" && c[1] === "create")).toBe(false);
  });
});

describe("ship-pr.mjs existing PR/MR with another base or from a fork", () => {
  test("GitHub: an open PR on another base is updated, its base kept and named", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb, { view: `echo '{"number":7,"state":"OPEN","url":"${PR_URL}","baseRefName":"develop"}'; exit 0` });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    const res = oneLine(r.stdout);
    expect(res.status).toBe("updated");
    expect(res.detail).toBe("existing PR/MR targets develop, not main; kept its base");
    expect(calls(sb, "gh").flat().some((a) => a.startsWith("--base"))).toBe(false);
  });

  test("GitLab: an opened MR on another target branch is updated, its base kept and named", () => {
    const sb = sandbox("https://gitlab.example.com/acme/repo.git");
    glabStub(sb, { lookup: `[{"iid":3,"web_url":"${MR_URL}","target_branch":"develop"}]` });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout).detail).toBe("existing PR/MR targets develop, not main; kept its base");
  });

  test("GitLab: a fork's MR with the same source branch is skipped; a same-project MR after it is updated", () => {
    const sb = sandbox("https://gitlab.example.com/acme/repo.git");
    glabStub(sb, { lookup: `[{"iid":9,"web_url":"https://gitlab.example.com/fork/repo/-/merge_requests/9","source_project_id":2,"target_project_id":1},{"iid":3,"web_url":"${MR_URL}","source_project_id":1,"target_project_id":1}]` });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout)).toMatchObject({ status: "updated", prId: "3" });
  });

  test("GitLab: only a fork's MR → a new MR is created", () => {
    const sb = sandbox("https://gitlab.example.com/acme/repo.git");
    glabStub(sb, { lookup: `[{"iid":9,"web_url":"https://gitlab.example.com/fork/repo/-/merge_requests/9","source_project_id":2,"target_project_id":1}]` });
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout)).toMatchObject({ status: "created", prId: "3" });
  });
});

describe("ship-pr.mjs merge check", () => {
  test("--merge-check on a clean PR → mergeState clean", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb);
    const r = shipPr(sb, [...std(sb), "--merge-check"]);
    expect(r.status).toBe(0);
    expect(oneLine(r.stdout)).toEqual({ status: "created", url: PR_URL, platform: "github", prId: "7", mergeState: "clean" });
    expect(calls(sb, "gh")).toContainEqual(["pr", "view", "7", "--json", "mergeable,mergeStateStatus"]);
  });

  test("--merge-check, BEHIND and a failing update-branch → exit 1, blocked with the PR url kept", () => {
    const sb = sandbox(GH_URL);
    ghStub(sb, { merge: "{\"mergeable\":\"UNKNOWN\",\"mergeStateStatus\":\"BEHIND\"}" });
    const r = shipPr(sb, [...std(sb), "--merge-check"]);
    expect(r.status).toBe(1);
    const res = oneLine(r.stdout);
    expect(res.status).toBe("blocked");
    expect(res.url).toBe(PR_URL);
    expect(res.platform).toBe("github");
    expect(res.prId).toBe("7");
    expect(res).not.toHaveProperty("mergeState");
    expect(res.detail).toContain("gh pr update-branch 7 failed");
    expect(String(res.detail).endsWith(`(PR/MR: ${PR_URL})`)).toBe(true);
  });
});

describe("ship-pr.mjs usage and inputs", () => {
  /** Argument errors: each exits 64 with the usage line. */
  const usageRows: { name: string; args: (sb: Sandbox) => string[] }[] = [
    { name: "no arguments", args: () => [] },
    { name: "one positional", args: () => ["feature"] },
    { name: "missing --title-file", args: (sb) => ["feature", "main", "--body-file", sb.body] },
    { name: "missing --body-file", args: (sb) => ["feature", "main", "--title-file", sb.titleFile] },
    { name: "unknown flag --force", args: (sb) => [...std(sb), "--force"] },
    { name: "branch starting with -", args: (sb) => ["-x", "main", "--title-file", sb.titleFile, "--body-file", sb.body] },
    { name: "repeated --title-file", args: (sb) => [...std(sb), "--title-file", sb.titleFile] },
    { name: "empty --title-file value", args: (sb) => ["feature", "main", "--title-file", "", "--body-file", sb.body] },
    { name: "branch equal to base", args: (sb) => ["main", "main", "--title-file", sb.titleFile, "--body-file", sb.body] },
  ];
  for (const row of usageRows) {
    test(`usage error: ${row.name} → exit 64, usage line on stderr, one blocked JSON line`, () => {
      const sb = sandbox(GH_URL);
      ghStub(sb);
      const r = shipPr(sb, row.args(sb));
      expect(r.status).toBe(64);
      expect(r.stderr).toContain(USAGE);
      expect(oneLine(r.stdout)).toEqual({ status: "blocked", detail: USAGE });
      expect(calls(sb, "gh")).toEqual([]);
      expect(bareFeature(sb)).toBe("");
    });
  }

  test("title with shell metacharacters is passed verbatim", () => {
    const TITLE = "Fix \"quotes\" & $HOME `ticks` 'single' ; | > <";
    const sb = sandbox(GH_URL);
    ghStub(sb);
    writeFileSync(sb.titleFile, `${TITLE}\n`);
    const r = shipPr(sb, std(sb));
    expect(r.status).toBe(0);
    expect(calls(sb, "gh")).toContainEqual(["pr", "create", "--base=main", `--title=${TITLE}`, `--body-file=${sb.body}`]);
  });

  /** Title and body file errors: exit code and exact blocked detail. */
  const inputRows: { name: string; title?: string; removeTitle?: boolean; body?: string; removeBody?: boolean; code: number; detail: (sb: Sandbox) => string }[] = [
    { name: "a title with an inner newline", title: "Add\nfeature\n", code: 64, detail: () => "title must be one line" },
    { name: "an empty title", title: "\n", code: 64, detail: () => "title is empty" },
    { name: "an unreadable title file", removeTitle: true, code: 64, detail: (sb) => `title file ${sb.titleFile}: unreadable` },
    { name: "an unreadable body file", removeBody: true, code: 64, detail: (sb) => `body file ${sb.body}: unreadable` },
    { name: "an empty body file", body: "", code: 1, detail: (sb) => `body file ${sb.body} is empty` },
  ];
  for (const row of inputRows) {
    test(`input error: ${row.name} → exit ${row.code}, blocked, nothing pushed`, () => {
      const sb = sandbox(GH_URL);
      ghStub(sb);
      if (row.title !== undefined) writeFileSync(sb.titleFile, row.title);
      if (row.removeTitle) rmSync(sb.titleFile);
      if (row.body !== undefined) writeFileSync(sb.body, row.body);
      if (row.removeBody) rmSync(sb.body);
      const r = shipPr(sb, std(sb));
      expect(r.status).toBe(row.code);
      expect(oneLine(r.stdout)).toEqual({ status: "blocked", detail: row.detail(sb) });
      expect(calls(sb, "gh")).toEqual([]);
      expect(bareFeature(sb)).toBe("");
    });
  }
});

describe("ship-pr.mjs sources", () => {
  test("no merge, auto-merge, edit or forced-push text; one spawnSync with a timeout; no --version; the 540 s deadline", () => {
    const pr = readFileSync(join(SRC, "ship-pr.ts"), "utf8");
    const mod = readFileSync(join(SRC, "mergeable.ts"), "utf8");
    const forbidden = /--force|--force-with-lease|checkout\s+--ours|checkout\s+--theirs|pr\s+merge|mr\s+merge|pr\s+edit|--auto\b/;
    expect(pr).not.toMatch(forbidden);
    expect(mod).not.toMatch(forbidden);
    expect(pr).not.toContain("spawnSync(");
    expect(mod.split("spawnSync(")).toHaveLength(2);
    expect(mod).toMatch(/spawnSync\([^)]*timeout:/);
    expect(pr).not.toContain("\"--version\"");
    expect(pr).toContain("540_000");
    expect(pr.split("\n")[0]).toBe("#!/usr/bin/env node");
  });
});
