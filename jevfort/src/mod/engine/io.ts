import type { Question } from "../jev/types.js";
import type { EngineInterface as Engine } from "claude-code";
import type { CommandInfo, CompleteRequest, SessionMessages, ToolInfo, ToolResult } from "./data.js";

/** What `$.model.complete` answers. */
export type Completion = Awaited<ReturnType<Engine["model"]["complete"]>>;

/** What `$.session.usage` answers. */
export type Usage = Awaited<ReturnType<Engine["session"]["usage"]>>;

/** A pending timer. */
export type Timer = { cancel(): void };

/** What `$.fs.stat` answers for a file the mod probes. */
export type Stat = { kind: string; size: number; isLink?: boolean };

/**
 * What the mod's logic needs from the engine. register.ts builds it over `$` for one hook call (the engine does not
 * let `$` itself leave register.ts). Every member forwards the engine call as it is: a rejection stays the caller's to
 * handle.
 */
export type Io = {
  now(): Promise<number>;
  after(ms: number, fn: () => void): Timer;
  /** `TYPESAFE_API_KEY`, `TYPESAFE_BASE_URL` and `JEV_URL`: jev-api's endpoint variables. */
  jevEnv(): Promise<[string | undefined, string | undefined, string | undefined]>;
  /** `CLAUDE_CODE_TMPDIR` and `TMPDIR`. */
  tmpEnv(): Promise<[string | undefined, string | undefined]>;
  sessionId(): Promise<string>;
  cwd(): Promise<string>;
  messages(agentId?: string): Promise<SessionMessages>;
  usage(): Promise<Usage>;
  tools(): Promise<Array<ToolInfo>>;
  commands(): Promise<Array<CommandInfo>>;
  request(state: string, questions: ReadonlyArray<Question>, timeoutS: number): Promise<ToolResult>;
  complete(request: CompleteRequest): Promise<Completion>;
  storeNames(key: string): Promise<Array<string>>;
  storeSet(key: string, names: ReadonlyArray<string>): Promise<void>;
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string | undefined>;
  stat(path: string): Promise<Stat | undefined>;
  compact(): Promise<void>;
  /** Asks the render hooks to draw again; false when the engine refused. */
  invalidate(): boolean;
  /** One debug-log line; false when the engine refused. */
  log(text: string): boolean;
};
