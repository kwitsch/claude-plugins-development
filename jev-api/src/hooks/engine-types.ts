import type { Json } from "../shared/basics.js";
import type { TOOL, ToolCall, ToolResult } from "./types.js";

type FetchResponse = {
  status: number;
  ok: boolean;
  text: string;
};

/** A tool registration passed to `$.tool.register`. */
export type ToolSpec = {
  /** The bare tool name (the engine prefixes it with `mcp__jev-api__`). */
  name: typeof TOOL;
  /** What the model reads to decide when to use the tool. */
  description: string;
  /** JSON Schema of the tool input. */
  inputSchema: {
    /** Always an object schema. */
    type: "object";
    /** The input fields, by name. */
    properties: Record<string, Json>;
    /** The input fields that must be given. */
    required: Array<string>;
  };
};

/** An MCP tool result as `$.mcp.call` resolves it. */
export type McpResult = {
  /** Whether the tool reported a failure. */
  isError?: boolean;
  /** The result's content blocks; the text of the first text block carries the JSON. */
  content?: Array<{ type: string; text?: string }>;
  /** The same result as an object, where the server gives one. */
  structuredContent?: Json;
};

/** The part of the engine interface `$` this module uses. */
export type Engine = {
  /** Timers. */
  clock: {
    /** Runs `fn` once after `ms` milliseconds; the handle cancels the pending run. */
    after(ms: number, fn: () => void): { cancel(): void };
    /** The current time in milliseconds since the epoch (the engine's clock: tests set it). */
    now(): Promise<number>;
  };
  /** MCP servers: the plugin's own HTTP transport server (`.mcp.json` key `http`). */
  mcp: {
    /** Connects to a server of this plugin by its `.mcp.json` key; waits for the connection. `server` is the namespaced name `call` takes. */
    connect(key: string): Promise<{ isConnected: boolean; server?: string; message?: string }>;
    /** Calls a tool of a connected server; resolves the MCP tool result. Neither a timeout nor a signal can be given, and the dispatch's abandonment does not cancel it (measured live, 2.1.325). */
    call(server: string, tool: string, args: Record<string, Json>): Promise<McpResult>;
  };
  /** User-visible output. */
  ui: {
    /** Writes a line to the plugin log. */
    log(text: string): void;
  };
  /** The plugin's own JSON key-value store, kept between sessions (a mod cannot read `CLAUDE_PLUGIN_DATA`: live, 2.1.325). */
  store: {
    /** Reads a value; undefined when the key is unset. */
    get(key: string): Promise<Json | undefined>;
    /** Writes a value (any JSON). */
    set(key: string, value: Json): Promise<void>;
  };
  /** Environment variables. */
  env: {
    /** Reads a variable; undefined when unset. */
    get(name: string): Promise<string | undefined>;
  };
  /** HTTP client. */
  http: {
    /** Sends a request; resolves the response (rejects on network failure). */
    fetch(url: string, init: { method: string; headers: Record<string, string>; body: string }): Promise<FetchResponse>;
  };
  /** Model requests: the stand-in for Jev when no System One access is configured. */
  model: {
    /** Asks a model one question; resolves the reply, or `isAnswered: false` with the reason. `options.signal` cuts the call (the request has no such field). */
    complete(spec: { model: string; system: string; prompt: string; maxTokens: number; timeoutMs: number }, options?: { signal?: AbortSignal }): Promise<{ isAnswered: true; text: string } | { isAnswered: false; reason: string }>;
  };
  /** Tool registry. */
  tool: {
    /** Registers a tool; resolves the full tool name the engine gave it (a hook above may answer anything). */
    register(spec: ToolSpec): Promise<{ tool?: string } | undefined>;
  };
};

type Next<E, R> = ((e: E) => Promise<R>) & {
  readonly signal: AbortSignal;
  readonly origin?: { readonly plugin: string; readonly tier?: string };
};

/**
 * A hook: the engine, the event, the rest of the chain.
 *
 * @typeParam E - The event's input.
 * @typeParam R - What the hook resolves.
 */
export type Hook<E, R> = ($: Engine, e: E, next: Next<E, R>) => Promise<R>;

/** The `on` registrar of the module: one overload per hooked event. */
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
  (event: "tool.call", hook: Hook<ToolCall, ToolResult>): void;
  /**
   * Hooks `tool.check`: the permission step of a tool call, answered with an allow or deny decision or passed on.
   *
   * @param event - The event name.
   * @param hook - The hook.
   */
  (event: "tool.check", hook: Hook<{ tool: string }, unknown>): void;
};
