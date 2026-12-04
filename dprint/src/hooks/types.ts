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

/** The part of the engine interface `$` this module uses. */
export type Engine = {
  /** Filesystem reads. */
  fs: {
    /** Whether the path exists. */
    exists(path: string): Promise<boolean>;
  };
  /** User interface. */
  ui: {
    /** Shows a toast. */
    toast(text: string, options?: { timeoutMs?: number }): void;
  };
  /** Session facts. */
  session: {
    /** Absolute cwd of the session. */
    cwd(): Promise<string>;
  };
  /** Clock. */
  clock: {
    /** Milliseconds since the epoch (followed by `mock.clock` in tests). */
    now(): Promise<number>;
  };
  /** Environment of the Claude Code process. */
  env: {
    /** Value of the variable, `undefined` when unset. */
    get(name: string): Promise<string | undefined>;
  };
  /** Child processes. */
  process: {
    /** Run `argv` without a shell; resolves with the exit code, rejects when the program cannot start or times out. */
    run(argv: Array<string>, init?: { cwd?: string; timeoutMs?: number }): Promise<{ exitCode: number; stdout: string; stderr: string }>;
  };
};

/** Continue the hook chain. */
// oxlint-disable-next-line quality/no-unknown-returns -- open boundary: the chain resolves whatever the engine's event result is, a hook passes it through
export type Next = (e: unknown) => Promise<unknown>;

/** A function hook. */
// oxlint-disable-next-line quality/no-unknown-returns -- open boundary: a hook resolves whatever the engine's event result is
export type Hook = ($: Engine, e: unknown, next: Next) => Promise<unknown>;

/** The `on` the engine passes to `register`. */
export type On = {
  /** Hook an event. */
  (event: string, hook: Hook): void;
  /** Hook an event filtered by a matcher. */
  (event: string, matcher: { tool: string }, hook: Hook): void;
};

/** Where a worktree tool reports the directory it moved to. */
export type WorktreeResult = { worktreePath?: string; restoredCwd?: string } | null | undefined;
