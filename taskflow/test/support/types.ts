import type { Engine } from "claude-code/testing";
import type { compactionMark } from "../../src/mod/compaction.ts";

/** The test's `$`. */
export type Runner = Engine;

/** What jev-api's tool answers: a result text or a refusal. */
export type Jev = { result: string } | { deny: string };

/** What the plain model answers. */
type Usage = { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number };

export type Model = { value: { isAnswered: true; text: string; usage: Usage } } | { value: { isAnswered: false; reason: "aborted"; usage: Usage } };

/** What one CLI run answers. */
export type Run = { exitCode: number; stdout: string };

/** One transcript row, as `$.session.messages` answers it. */
export type SessionMessage = Parameters<typeof compactionMark>[0][number];

/** The fake machine the environment probes and the file check look at. */
export type World = {
  /** Full tool names `$.tool.list()` reports. */
  tools?: Array<string>;
  /** Files `fs.exists`/`fs.read`/`fs.stat` know, path → text. */
  files?: Record<string, string>;
  /** Paths `fs.stat` reports as files (CLI candidates). */
  bins?: Array<string>;
  /** Paths `fs.exists` reports and `fs.stat` answers as directories. */
  dirs?: Array<string>;
  /** Stat sizes that override a file's UTF-8 byte length, path → size. */
  sizes?: Record<string, number>;
  /** `fs.read` never answers. */
  hangRead?: boolean;
  /** Environment variables (default `PATH=/usr/bin`, `HOME=/home/u`). */
  env?: Record<string, string>;
  /** What `coderabbit auth status --agent` answers; `"hang"` never answers. */
  auth?: Run | "hang";
  /** What `coderabbit usage --agent` answers (default exit 0, `{}`). */
  usage?: Run;
  /** What `graphmind which` answers (default exit 1); `"hang"` never answers. */
  which?: Run | "hang";
  /** The session id `$.session.id()` answers (default `s1`). */
  sessionId?: string;
  /** `$.session.id()` refuses. */
  refuseId?: boolean;
  /** The session cwd (default `/proj`). */
  cwd?: string;
  /** The main transcript rows `$.session.messages({})` answers (default none). */
  messages?: Array<SessionMessage>;
  /** `$.session.messages({})` answers only after this promise settles. */
  messagesGate?: Promise<void>;
  /** `fs.stat` of a path in `bins` answers only after this promise settles. */
  binGate?: Promise<void>;
  /** Every probe stub refuses. */
  refuse?: boolean;
};
