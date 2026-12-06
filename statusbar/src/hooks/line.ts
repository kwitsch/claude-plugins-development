// oxlint-disable landmines/max-exports-per-module -- the pure status-line model: the field types and the three line builders (statusFields, statusLine, boxesWidth) plus gitBranch share one input type; splitting would break the statusbar tests' single import
/** What the line is built from; a percentage is undefined when Claude Code has none yet. */
export type LineInput = {
  /** The session's working directory. */
  cwd: string;
  /** Whether `cwd` lies in a git repository. */
  isGit: boolean;
  /** The branch, the short hash of a detached HEAD, or `""`. */
  branch: string;
  /** The main checkout's directory; the folder segment shows its last part. Absent or `""`: the cwd's. */
  root?: string;
  /** Whether `cwd` lies in a linked worktree (prefixes the branch with 🌳). */
  worktree?: boolean;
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

/** A field's color, as a raw Ink color name; absent = the terminal's default. */
export type FieldColor = "red" | "yellow" | "green";

/** One status line field: its text without escapes and its color. */
export type Field = { text: string; color?: FieldColor };

const RED = "\u001b[0;31m";
const GREEN = "\u001b[0;32m";
const YELLOW = "\u001b[0;33m";
const RESET = "\u001b[0m";
const CODES: Record<FieldColor, string> = { red: RED, yellow: YELLOW, green: GREEN };
const FOLDER = "\u{1F4C2}";
const BRANCH = "\u{2387}";
const TREE = "\u{1F333}";
const CONTEXT = "\u{1F5C3}\u{FE0F}";
const FIVE_HOUR = "\u{1F554}";
const SEVEN_DAY = "\u{1F5D3}\u{FE0F}";

function roundHalfEven(x: number) {
  const f = Math.floor(x);
  const d = x - f;
  const r = d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;

  return r === 0 ? 0 : r;
}

function paint(color: string | undefined, text: string) {
  return color === undefined ? text : `${color}${text}${RESET}`;
}

function finite(v: number | undefined) {
  return v !== undefined && Number.isFinite(v) ? v : undefined;
}

const WINDOWS = /^(?:[A-Za-z]:|\\\\)/;

function stripSep(path: string) {
  return path.replace(WINDOWS.test(path) ? /[/\\]+$/ : /\/+$/, "");
}

function lastSep(path: string) {
  return WINDOWS.test(path) ? Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) : path.lastIndexOf("/");
}

function field(text: string, color: FieldColor | undefined) {
  const f: Field = color === undefined ? { text } : { text, color };

  return f;
}

function quota(glyph: string, value: number | undefined) {
  const v = finite(value);

  if (v === undefined) {
    return field(`${glyph} 0%`, undefined);
  }

  const p = roundHalfEven(v);

  return field(`${glyph} ${p}%`, p >= 90 ? "red" : p >= 80 ? "yellow" : "green");
}

/**
 * The fields of the line `statusline-command.sh` prints, in order: folder (red outside git), branch, context %,
 * 5-hour % and 7-day %. Three deliberate divergences from the script: inside git the folder is the last part of the
 * main checkout's directory (`root`), a linked worktree prefixes the branch with 🌳, and the 7-day field is always
 * present (`0%` without a figure). A field without a color has no `color` key.
 *
 * @param input - What the line is built from.
 * @returns Each field's text (no escapes) and color.
 */
export function statusFields(input: LineInput) {
  const base = input.isGit && input.root ? input.root : input.cwd;
  const trimmed = stripSep(base);
  const folder = trimmed.slice(lastSep(trimmed) + 1) || base;
  const fields: Array<Field> = [field(`${FOLDER} ${folder}`, input.isGit ? undefined : "red")];

  if (input.isGit && input.branch !== "") {
    fields.push(field(`${input.worktree ? `${TREE} ` : ""}${BRANCH} ${input.branch}`, undefined));
  }

  const context = finite(input.context);

  if (context === undefined) {
    fields.push(field(`${CONTEXT} 0%`, undefined));
  } else {
    const p = roundHalfEven(context);

    fields.push(field(`${CONTEXT} ${p}%`, p <= 60 ? "green" : p <= 80 ? "yellow" : "red"));
  }

  fields.push(quota(FIVE_HOUR, input.fiveHour), quota(SEVEN_DAY, input.sevenDay));

  return fields;
}

/**
 * The line `statusline-command.sh` prints, without its trailing newline: the text form of `statusFields`, each
 * field painted in its ANSI color and joined with `" | "`.
 *
 * @param input - What the line is built from.
 * @returns The ANSI line.
 */
export function statusLine(input: LineInput) {
  return statusFields(input).map((f) => paint(f.color === undefined ? undefined : CODES[f.color], f.text)).join(" | ");
}

function width(text: string) {
  let n = 0;

  for (const ch of text) {
    n += (ch.codePointAt(0) ?? 0) >= 0x11_00 ? 2 : 1;
  }

  return n;
}

/**
 * The columns a row of bordered boxes needs: each text's width plus 2 border columns per box (a spacer adds 0).
 * Over-estimates: every code point from U+1100 up (CJK, Hangul, full-width forms, emoji, variation selectors, `⎇`) counts as 2 columns, so the guard never lets a wide folder or branch name wrap; narrow symbols above U+1100 only switch to the text line a few columns early.
 *
 * @param texts - The texts of the boxes, without escapes.
 * @returns The columns the row needs.
 */
export function boxesWidth(texts: ReadonlyArray<string>) {
  let sum = 0;

  for (const text of texts) {
    sum += width(text) + 2;
  }

  return sum;
}

const HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const HEADS = "ref: refs/heads/";

async function headBranch(fs: GitFs, path: string) {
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

function isAbsolute(path: string) {
  return path.startsWith("/") || path.startsWith("\\") || /^[A-Za-z]:[/\\]/.test(path);
}

function normalizePath(path: string) {
  const parts = path.split(WINDOWS.test(path) ? /[/\\]/ : "/");
  const first = parts[0] ?? "";
  const rooted = first === "" || /^[A-Za-z]:$/.test(first);
  const out: Array<string> = [];

  for (const segment of rooted ? parts.slice(1) : parts) {
    if (segment === "" || segment === ".") {
      continue;
    }

    if (segment !== "..") {
      out.push(segment);

      continue;
    }

    if (out.length > 0 && out.at(-1) !== "..") {
      out.pop();
    } else if (!rooted) {
      out.push("..");
    }
  }

  return rooted ? `${first}/${out.join("/")}` : out.join("/") || ".";
}

async function commonDir(fs: GitFs, gitdir: string) {
  let text: string;

  try {
    text = await fs.read(`${gitdir}/commondir`);
  } catch {
    return undefined;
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
