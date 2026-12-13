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
  /** Omit the context field (another plugin shows the context fill). */
  hideContext?: boolean;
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
