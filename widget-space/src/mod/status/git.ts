import type { GitFs } from "./types.ts";
import { isAbsolute, lastSep, normalizePath, stripSep } from "./path.ts";

const HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const HEADS = "ref: refs/heads/";

const NO_BRANCH = "";

const NO_COMMONDIR = undefined;

async function headBranch(fs: GitFs, path: string) {
  let text: string;

  try {
    text = await fs.read(path);
  } catch {
    return NO_BRANCH;
  }

  const head = text.endsWith("\n") ? text.slice(0, -1) : text;

  if (head.startsWith(HEADS)) {
    return head.slice(HEADS.length);
  }

  return HASH.test(head) ? head.slice(0, 7) : "";
}

async function commonDir(fs: GitFs, gitdir: string) {
  let text: string;

  try {
    text = await fs.read(`${gitdir}/commondir`);
  } catch {
    return NO_COMMONDIR;
  }

  const target = text.trim();

  if (target === "") {
    return undefined;
  }

  return normalizePath(isAbsolute(target) ? target : `${gitdir}/${target}`);
}

function mainRoot(common: string) {
  const i = lastSep(common);
  const last = common.slice(i + 1);

  if (last === ".git") {
    return common.slice(0, i) || "/";
  }

  if (last.length > ".git".length && last.endsWith(".git")) {
    return common.slice(0, -".git".length);
  }

  return common;
}

/**
 * Repo detection and branch as `git -C <cwd>` would report them: walks up from `cwd` to the first `.git`; a `.git`
 * file (linked worktree, submodule) is followed through its `gitdir:` line, a relative one resolved against the
 * `.git` file's directory. A gitdir holding a readable, non-empty `commondir` is a linked worktree; its common dir
 * names the main checkout.
 *
 * @param cwd - The session's working directory.
 * @param fs - Filesystem reads (`$.fs.exists` / `$.fs.read`).
 * @returns `isGit` (a `.git` was found and, for a file, holds `gitdir:`), the branch (`""` when none), `worktree`
 *   (cwd lies in a linked worktree) and `root` (the main checkout's directory: the common dir's parent for a
 *   worktree, `<name>` for a bare `<name>.git`, else the directory holding `.git`; `""` outside git).
 * @throws When `fs` rejects anything but the HEAD and `commondir` reads.
 */
export async function gitBranch(cwd: string, fs: GitFs) {
  let dir = stripSep(cwd);

  for (;;) {
    const dotGit = `${dir}/.git`;

    if (await fs.exists(`${dotGit}/HEAD`)) {
      return { isGit: true, branch: await headBranch(fs, `${dotGit}/HEAD`), worktree: false, root: dir || "/" };
    }

    if (await fs.exists(dotGit)) {
      const line = (await fs.read(dotGit)).split("\n").find((l) => l.startsWith("gitdir:"));

      if (line === undefined) {
        return { isGit: false, branch: "", worktree: false, root: "" };
      }

      const target = stripSep(line.slice("gitdir:".length).trim());
      const gitdir = isAbsolute(target) ? target : `${dir}/${target}`;

      const common = await commonDir(fs, gitdir);

      return { isGit: true, branch: await headBranch(fs, `${gitdir}/HEAD`), worktree: common !== undefined, root: common === undefined ? dir || "/" : mainRoot(common) };
    }

    const i = lastSep(dir);

    if (i < 0) {
      return { isGit: false, branch: "", worktree: false, root: "" };
    }

    dir = dir.slice(0, i);
  }
}
