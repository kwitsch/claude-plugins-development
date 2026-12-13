import { expect, test } from "vitest";
import { gitBranch } from "./git.ts";
import type { GitFs } from "./types.ts";

function memFs(files: Map<string, string>, failRead?: string): GitFs {
  return {
    exists: async (path) => files.has(path) || [...files.keys()].some((k) => k.startsWith(`${path}/`)),
    read: async (path) => {
      const text = files.get(path);

      if (path === failRead || text === undefined) {
        throw new Error(`ENOENT: ${path}`);
      }

      return text;
    },
  };
}

const SHA = "0123456789abcdef0123456789abcdef01234567";
const MAIN = "ref: refs/heads/main\n";

type Git = { isGit: boolean; branch: string; worktree: boolean; root: string };

const NONE: Git = { isGit: false, branch: "", worktree: false, root: "" };
const repo = (branch: string, root: string): Git => ({ isGit: true, branch, worktree: false, root });
const tree = (branch: string, root: string): Git => ({ isGit: true, branch, worktree: true, root });

const WT: Array<[string, string]> = [
  ["/w/.git", "gitdir: /r/.git/worktrees/w\n"],
  ["/r/.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"],
  ["/r/.git/worktrees/w/commondir", "../..\n"],
];

const gitRows: Array<[string, string, Array<[string, string]>, string | undefined, Git]> = [
  ["repo root", "/r", [["/r/.git/HEAD", MAIN]], undefined, repo("main", "/r")],
  ["subdirectory", "/r/a/b", [["/r/.git/HEAD", MAIN]], undefined, repo("main", "/r")],
  ["trailing separator on cwd", "/r/a/", [["/r/.git/HEAD", MAIN]], undefined, repo("main", "/r")],
  ["slash branch", "/r", [["/r/.git/HEAD", "ref: refs/heads/feature/x\n"]], undefined, repo("feature/x", "/r")],
  ["detached HEAD", "/r", [["/r/.git/HEAD", `${SHA}\n`]], undefined, repo("0123456", "/r")],
  ["detached HEAD, sha256", "/r", [["/r/.git/HEAD", `${SHA}${SHA.slice(0, 24)}\n`]], undefined, repo("0123456", "/r")],
  ["linked worktree without commondir", "/w/sub", [["/w/.git", "gitdir: /r/.git/worktrees/w\n"], ["/r/.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"]], undefined, repo("wt", "/w")],
  ["relative gitdir", "/m", [["/m/.git", "gitdir: modules/m\n"], ["/m/modules/m/HEAD", "ref: refs/heads/dev\n"]], undefined, repo("dev", "/m")],
  ["no .git up to /", "/x/y", [["/r/.git/HEAD", MAIN]], undefined, NONE],
  [".git file without gitdir", "/w", [["/w/.git", "something else\n"]], undefined, NONE],
  ["HEAD read rejects", "/r", [["/r/.git/HEAD", MAIN]], "/r/.git/HEAD", repo("", "/r")],
  ["garbage HEAD", "/r", [["/r/.git/HEAD", "garbage\n"]], undefined, repo("", "/r")],
  ["ref outside refs/heads", "/r", [["/r/.git/HEAD", "ref: refs/remotes/origin/main\n"]], undefined, repo("", "/r")],
  ["POSIX backslash is no separator", String.raw`/w/a\b`, [["/w/a/.git/HEAD", MAIN]], undefined, NONE],
  [".git at the root", "/a", [["/.git/HEAD", "ref: refs/heads/root\n"]], undefined, repo("root", "/")],
  ["linked worktree, relative commondir", "/w", WT, undefined, tree("wt", "/r")],
  ["linked worktree, cwd in a subdirectory", "/w/src/deep", WT, undefined, tree("wt", "/r")],
  ["linked worktree, absolute commondir", "/w", [["/w/.git", "gitdir: /r/.git/worktrees/w\n"], ["/r/.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"], ["/r/.git/worktrees/w/commondir", "/r/.git\n"]], undefined, tree("wt", "/r")],
  [
    "relative gitdir and relative commondir",
    "/p/w",
    [["/p/w/.git", "gitdir: ../r/.git/worktrees/w\n"], ["/p/w/../r/.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"], ["/p/w/../r/.git/worktrees/w/commondir", "../..\n"]],
    undefined,
    tree("wt", "/p/r"),
  ],
  ["submodule: no commondir", "/s/m", [["/s/m/.git", "gitdir: /s/.git/modules/m\n"], ["/s/.git/modules/m/HEAD", MAIN]], undefined, repo("main", "/s/m")],
  ["empty commondir is no worktree", "/w", [["/w/.git", "gitdir: /r/.git/worktrees/w\n"], ["/r/.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"], ["/r/.git/worktrees/w/commondir", "\n"]], undefined, repo("wt", "/w")],
  ["rejected commondir read is no worktree", "/w", WT, "/r/.git/worktrees/w/commondir", repo("wt", "/w")],
  [
    "bare common dir drops its .git suffix",
    "/w",
    [["/w/.git", "gitdir: /x/repo.git/worktrees/w\n"], ["/x/repo.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"], ["/x/repo.git/worktrees/w/commondir", "../..\n"]],
    undefined,
    tree("wt", "/x/repo"),
  ],
];

for (const [label, cwd, files, failRead, expected] of gitRows) {
  test(`gitBranch: ${label}`, async () => {
    expect(await gitBranch(cwd, memFs(new Map(files), failRead))).toEqual(expected);
  });
}

test("gitBranch: a rejected .git file read propagates", async () => {
  await expect(gitBranch("/w", memFs(new Map([["/w/.git", "gitdir: /r\n"]]), "/w/.git"))).rejects.toThrow("ENOENT");
});
