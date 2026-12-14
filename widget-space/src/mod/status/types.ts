/** The subset of `$.fs` the git lookup needs. */
export type GitFs = {
  /** Whether `path` exists. */
  exists(path: string): Promise<boolean>;
  /** The text of the file at `path`; rejects when it cannot be read. */
  read(path: string): Promise<string>;
};

/** What the built-in statusbar widgets are built from; a percentage is undefined when Claude Code has none yet. */
export type StatusInput = {
  /** The session's working directory. */
  cwd: string;
  /** Whether `cwd` lies in a git repository. */
  isGit: boolean;
  /** The branch, the short hash of a detached HEAD, or `""`. */
  branch: string;
  /** The main checkout's directory; the folder widget shows its last part. Absent or `""`: the cwd's. */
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

/** The part of `$.session.usage()` the widgets read. */
export type Usage = {
  context: { percent?: number | null; tokens?: number | null; window?: number | null };
  rateLimits?: ReadonlyArray<{ kind: string; percentUsed?: number | null; resetsAt?: string }>;
};
