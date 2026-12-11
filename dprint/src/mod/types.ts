/** Why one dprint is not usable: `kind` drives the caller's logic, `text` goes into the toast. */
export type Problem = {
  /** Spawn rejected (cannot start or timeout), non-zero exit, no version in the output, or below the minimum version. */
  kind: "start" | "exit" | "output" | "old";
  /** The reason as the toast shows it. */
  text: string;
};

/** One dprint probe, in flight or settled. */
export type Probe = {
  /** Why the dprint `findDprint` would pick is not usable, `null` when it is. */
  problem: Promise<string | null>;
  /** When the probe resolved with a problem or rejected (`$.clock.now()`); unset while in flight and after a success. */
  failedAt?: number;
};

/** What one `register()` call remembers between events (never module-level: the test kit reloads only the entry). */
export type NoticeState = {
  /** When the last toast was shown (`$.clock.now()`); the cause is machine-wide, so one toast per toast window covers every directory. */
  shownAt: number | undefined;
  /** The latest dprint probe; a success is kept for the life of the module, a failure for the retry window. */
  probe: Probe | null;
  /** Set once a probe succeeded: from then on no event walks the filesystem, as no toast can follow. */
  dprintRuns: boolean;
  /**
   * The last directory handed to a check (any hook); a Bash call re-checks only when the session cwd differs from it.
   * Never dropped: a config created later in the same dir waits for the next cwd change, worktree switch or session.
   */
  lastDir: string | undefined;
};

/** What the notice needs of the engine, handed over by `register.ts` as closures (only the entry touches `$`). */
export type NoticeIo = {
  /** `$.clock.now()`. */
  now: () => Promise<number>;
  /** `$.session.cwd()`. */
  cwd: () => Promise<string>;
  /** `$.env.get("HOME")`. */
  home: () => Promise<string | null | undefined>;
  /** `$.env.get("PATH")`. */
  pathVar: () => Promise<string | null | undefined>;
  /** `$.env.get("DPRINT_INSTALL")`. */
  install: () => Promise<string | null | undefined>;
  /** `$.fs.exists(path)`. */
  exists: (path: string) => Promise<boolean>;
  /** `$.process.run(argv, init)`, reduced to what the probe reads. */
  run: (argv: Array<string>, init: { cwd: string; timeoutMs: number }) => Promise<{ exitCode: number; stdout: string }>;
  /** `$.ui.toast(text, init)`. */
  toast: (text: string, init: { timeoutMs: number }) => void;
  /** A `$.ui.log(text, { to: "debug" })` line. */
  debug: (text: string) => void;
};
