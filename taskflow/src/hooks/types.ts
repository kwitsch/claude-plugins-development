export type Json = string | number | boolean | null | Array<Json> | { [k: string]: Json };

/** The result of `$.tool.call`. */
export type ToolResult = {
  /** The refusal text. */
  deny?: unknown;
  /** Whether core reported an error. */
  isError?: boolean;
  /** The tool's output. */
  result?: unknown;
  /** What the model would read. */
  text?: unknown;
};

/** One transcript row as `$.session.messages` lists it (the fields this module reads). */
export type SessionMessage = {
  /** Who wrote it. */
  role: "user" | "assistant";
  /** Its text. */
  text: string;
};

/** The part of `$` this module uses. */
export type Engine = {
  /** Tools. */
  tool: {
    /** Registers a tool; resolves the full name the engine gave it. */
    register(spec: { name: string; description: string; inputSchema: { type: "object"; properties: Record<string, Json>; required: Array<string> }; isDeferred?: boolean }): Promise<{ tool?: string } | undefined>;
    /** Calls a tool of any plugin (through every hook but this plugin's own tool.call). */
    call(input: { tool: string } & Record<string, Json>): Promise<ToolResult>;
    /** Lists the session's tools by full name. */
    list(): Promise<Array<{ name: string }>>;
  };
  /** Model requests. */
  model: {
    /** Asks a model one question; `options.signal` cuts the call. */
    complete(spec: { model: string; system: string; prompt: string; maxTokens: number; timeoutMs: number }, options?: { signal?: AbortSignal }): Promise<{ isAnswered: true; text: string } | { isAnswered: false; reason: string }>;
  };
  /** Timers. */
  clock: {
    /** Runs `fn` after `ms`; the handle cancels it. */
    after(ms: number, fn: () => void): { cancel(): void };
  };
  /** The plugin's log. */
  ui: {
    /** Logs one line (the engine adds the plugin's name). */
    log(text: string): void;
  };
  /** Environment variables of the Claude Code process. */
  env: {
    /** One variable's value, `undefined` when unset. */
    get(name: string): Promise<string | undefined>;
  };
  /** The file system. */
  fs: {
    /** Whether a path exists. */
    exists(path: string): Promise<boolean>;
    /** A file's text. */
    read(path: string): Promise<string>;
    /** What a path is. */
    stat(path: string): Promise<{
      /** The kind of the path. */
      kind: "file" | "dir" | "other";
      /** The file size in bytes as the engine reports it; guard it at runtime, the field may be absent. */
      size: number;
    }>;
  };
  /** The session. */
  session: {
    /** The session's working directory. */
    cwd(): Promise<string>;
    /** The session id; a new one after /clear and an in-process /resume. */
    id(): Promise<string>;
    /** The transcript rows; `{}` = the main conversation. */
    messages(opts: { agentId?: string }): Promise<Array<SessionMessage>>;
  };
  /** Child processes. */
  process: {
    /** Runs a program (no shell); `init.timeoutMs` bounds it. */
    run(argv: Array<string>, init?: { cwd?: string; timeoutMs?: number }): Promise<{ exitCode: number; stdout: string; stderr: string }>;
  };
};

/** The rest of the hook chain. */
type Next<E, R> = ((e: E) => Promise<R>) & {
  /** Aborts when the dispatch is abandoned. */
  readonly signal: AbortSignal;
  /** The plugin whose call raised the event; absent for a call of the model or the user. */
  readonly origin?: { readonly plugin: string };
};

/** A hook. */
type Hook<E, R> = ($: Engine, e: E, next: Next<E, R>) => Promise<R>;

/** A `tool.call` event: the full tool name plus the tool input. */
type ToolCall = { tool: string } & Record<string, Json>;

/** What a `tool.call` hook resolves. */
type ToolAnswer = { result?: Json; deny?: string };

/** A `tool.check` event: the full tool name and its input. */
type Check = { tool: string; input?: unknown };

/** A `tool.check` verdict; `rule` names the settings rule that decided, absent for a mode's bare verdict. */
export type Verdict = { decision: string; reason?: string; rule?: string };

/** The `on` registrar of the module. */
export type On = {
  /**
   * Hooks `session.start`.
   *
   * @param event - The event name.
   * @param hook - The hook.
   */
  (event: "session.start", hook: Hook<unknown, unknown>): void;
  /**
   * Hooks `tool.call`.
   *
   * @param event - The event name.
   * @param hook - The hook.
   */
  (event: "tool.call", hook: Hook<ToolCall, ToolAnswer>): void;
  /**
   * Hooks `tool.check`.
   *
   * @param event - The event name.
   * @param hook - The hook.
   */
  (event: "tool.check", hook: Hook<Check, Verdict>): void;
};
