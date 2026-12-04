/** What the line is built from; a percentage is undefined when Claude Code has none yet. */
export type LineInput = {
  /** The session's working directory. */
  cwd: string;
  /** Whether `cwd` lies in a git repository. */
  isGit: boolean;
  /** The branch, the short hash of a detached HEAD, or `""`. */
  branch: string;
  /** Context fill, 0-100. */
  context?: number;
  /** Used share of the 5-hour quota, 0-100. */
  fiveHour?: number;
  /** Used share of the 7-day quota, 0-100. */
  sevenDay?: number;
};

/** The subset of `$.fs` the git lookup needs. */
export type GitFs = {
  /** Whether `path` exists. */
  exists(path: string): Promise<boolean>;
  /** The text of the file at `path`; rejects when it cannot be read. */
  read(path: string): Promise<string>;
};

const RED = "\u001b[0;31m";
const GREEN = "\u001b[0;32m";
const YELLOW = "\u001b[0;33m";
const RESET = "\u001b[0m";
const FOLDER = "\u{1F4C2}";
const BRANCH = "\u{2387}";
const CONTEXT = "\u{1F5C3}\u{FE0F}";
const FIVE_HOUR = "\u{1F554}";
const SEVEN_DAY = "\u{1F5D3}\u{FE0F}";

function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  const r = d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;

  return r === 0 ? 0 : r;
}

function paint(color: string | undefined, text: string): string {
  return color === undefined ? text : `${color}${text}${RESET}`;
}

function finite(v: number | undefined): number | undefined {
  return v !== undefined && Number.isFinite(v) ? v : undefined;
}

const WINDOWS = /^(?:[A-Za-z]:|\\\\)/;

function stripSep(path: string): string {
  return path.replace(WINDOWS.test(path) ? /[/\\]+$/ : /\/+$/, "");
}

function lastSep(path: string): number {
  return WINDOWS.test(path) ? Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) : path.lastIndexOf("/");
}

/**
 * The line `statusline-command.sh` prints, without its trailing newline: folder (red outside git), branch, context %,
 * 5-hour % and, from 80 %, 7-day %, joined with `" | "`.
 *
 * @param input - What the line is built from.
 * @returns The ANSI line.
 */
export function statusLine(input: LineInput): string {
  const trimmed = stripSep(input.cwd);
  const folder = trimmed.slice(lastSep(trimmed) + 1) || input.cwd;
  const parts = [paint(input.isGit ? undefined : RED, `${FOLDER} ${folder}`)];

  if (input.isGit && input.branch !== "") {
    parts.push(`${BRANCH} ${input.branch}`);
  }

  const context = finite(input.context);

  if (context === undefined) {
    parts.push(`${CONTEXT} 0%`);
  } else {
    const p = roundHalfEven(context);

    parts.push(paint(p <= 60 ? GREEN : p <= 80 ? YELLOW : RED, `${CONTEXT} ${p}%`));
  }

  const five = finite(input.fiveHour);

  if (five === undefined) {
    parts.push(`${FIVE_HOUR} 0%`);
  } else {
    const p = roundHalfEven(five);

    parts.push(paint(p >= 90 ? RED : p >= 80 ? YELLOW : GREEN, `${FIVE_HOUR} ${p}%`));
  }

  const seven = finite(input.sevenDay);

  if (seven !== undefined) {
    const p = roundHalfEven(seven);

    if (p >= 80) {
      parts.push(paint(p >= 90 ? RED : YELLOW, `${SEVEN_DAY} ${p}%`));
    }
  }

  return parts.join(" | ");
}

const HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const HEADS = "ref: refs/heads/";

async function headBranch(fs: GitFs, path: string): Promise<string> {
  let text: string;

  try {
    text = await fs.read(path);
  } catch {
    return "";
  }

  const head = text.endsWith("\n") ? text.slice(0, -1) : text;

  if (head.startsWith(HEADS)) {
    return head.slice(HEADS.length);
  }

  return HASH.test(head) ? head.slice(0, 7) : "";
}

/**
 * Repo detection and branch as `git -C <cwd>` would report them: walks up from `cwd` to the first `.git`; a `.git`
 * file (linked worktree, submodule) is followed through its `gitdir:` line, a relative one resolved against the
 * `.git` file's directory.
 *
 * @param cwd - The session's working directory.
 * @param fs - Filesystem reads (`$.fs.exists` / `$.fs.read`).
 * @returns `isGit` (a `.git` was found and, for a file, holds `gitdir:`) and the branch (`""` when none).
 * @throws When `fs` rejects anything but the HEAD read.
 */
export async function gitBranch(cwd: string, fs: GitFs): Promise<{ isGit: boolean; branch: string }> {
  let dir = stripSep(cwd);

  for (;;) {
    const dotGit = `${dir}/.git`;
    let head: string | undefined;

    if (await fs.exists(`${dotGit}/HEAD`)) {
      head = `${dotGit}/HEAD`;
    } else if (await fs.exists(dotGit)) {
      const line = (await fs.read(dotGit)).split("\n").find((l) => l.startsWith("gitdir:"));

      if (line === undefined) {
        return { isGit: false, branch: "" };
      }

      const target = stripSep(line.slice("gitdir:".length).trim());
      const absolute = target.startsWith("/") || target.startsWith("\\") || /^[A-Za-z]:[/\\]/.test(target);

      head = `${absolute ? target : `${dir}/${target}`}/HEAD`;
    }

    if (head !== undefined) {
      return { isGit: true, branch: await headBranch(fs, head) };
    }

    const i = lastSep(dir);

    if (i < 0) {
      return { isGit: false, branch: "" };
    }

    dir = dir.slice(0, i);
  }
}
