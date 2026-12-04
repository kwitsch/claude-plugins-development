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
