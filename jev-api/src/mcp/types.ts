// oxlint-disable landmines/max-exports-per-module -- the server's one shared type vocabulary (question, result and injected I/O types); every logic module imports them from here
import type { Json } from "../shared/basics.js";
import type { DoFetch } from "../shared/http.js";

/** The System One question types a `request` question may have. */
export const TYPES = ["noul", "choice", "score"] as const;

/** One of {@link TYPES}. */
export type QuestionType = (typeof TYPES)[number];

/** The tool name: `request` asks one or more questions about one text in one System One request. */
export const TOOL = "request";

/** One System One question as sent in the request body. */
export type Question =
  | {
    /** The question type. */
    type: "noul";
    /** The yes/no question to answer. */
    instructions: string;
    /** Optional wording of true and false. */
    criteria?: { true?: string; false?: string };
  }
  | {
    /** The question type. */
    type: "choice";
    /** What to choose. */
    instructions: string;
    /** Option name to description. */
    criteria: Record<string, string>;
  }
  | {
    /** The question type. */
    type: "score";
    /** What to rate. */
    instructions: string;
    /** The levels, lowest first. */
    criteria: Array<string>;
  };

/** What the server's logic answers one call: the answers text, or the error text (`request: <reason>`) the server sends as an `isError` result. */
export type ToolResult = {
  /** The tool's output: the JSON array of the answers. */
  result?: unknown;
  /** The error text, starting with `request: `. */
  deny?: string;
} & Record<string, Json>;

/** The real HTTP call: like DoFetch, plus the signal that must reach `fetch` and the body read, so a deadline or a cancel closes the connection. */
export type SignalFetch = (url: string, init: Parameters<DoFetch>[1], signal: AbortSignal) => Promise<{ status: number; text: string }>;

/** What one `claude -p` child came to. */
export type ClaudeRun = {
  /** The exit code; null when the child was killed or never started. */
  code: number | null;
  /** Everything the child wrote to stdout, up to the cap. */
  stdout: string;
  /** The first characters the child wrote to stderr. */
  stderr: string;
  /** Whether stdout went over the cap and the child was killed. */
  tooLarge: boolean;
  /** The spawn error's code (`ENOENT`) or message; absent when the child started. */
  spawnError?: string;
  /** Whether the deadline killed the child. */
  timedOut: boolean;
  /** Whether the call's signal killed the child (checked before the deadline). */
  aborted: boolean;
};

/** Runs one `claude -p` child with `argv`, the prompt on stdin, killed at `timeoutMs` or when `signal` aborts; never rejects. */
export type RunClaude = (argv: Array<string>, stdin: string, timeoutMs: number, signal: AbortSignal) => Promise<ClaudeRun>;

/** The I/O the server's logic uses, injected so tests can stand in for every piece. */
export type Deps = {
  /** serve.ts passes realFetch; tests pass a double that sees the signal. */
  fetch: SignalFetch;
  /** serve.ts passes spawnClaude (haiku.ts). */
  runClaude: RunClaude;
  /** Date.now in serve.ts; tests inject. */
  now: () => number;
  /** join(CLAUDE_PLUGIN_DATA, "density.json"); undefined when the variable is unset or blank. */
  densityFile: string | undefined;
};
