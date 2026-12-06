// oxlint-disable landmines/max-exports-per-module -- the server's one shared type vocabulary (question, result and injected I/O types); every logic module imports them from here
import type { Json } from "../shared/basics.js";
import type { ZodType } from "zod";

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

/** TypeSafe API configuration read from the MCP server's environment. */
export type HttpEnv = {
  key?: string | undefined;
  base?: string | undefined;
  jevUrl?: string | undefined;
  model?: string | undefined;
};

/** What the server's logic answers one call: the answers text, or the error text (`request: <reason>`) the server sends as an `isError` result. */
export type ToolResult = {
  /** The tool's output: the JSON array of the answers. */
  result?: unknown;
  /** The error text, starting with `request: `. */
  deny?: string;
} & Record<string, Json>;

/** The HTTP transport injected into the TypeSafe AI SDK provider. */
export type SignalFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }, signal: AbortSignal) => Promise<{ status: number; text: string }>;

/** The structured object Haiku returns: one answer record per question id. */
export type HaikuOutput = { answers: Record<string, Record<string, Json>> };

/** Runs a structured Claude Code generation through the AI SDK. */
export type RunHaiku = (prompt: string, schema: ZodType, timeoutMs: number, signal: AbortSignal) => Promise<HaikuOutput>;

/** The I/O the server's logic uses, injected so tests can stand in for every piece. */
export type Deps = {
  /** The TypeSafe provider's transport; tests pass a double that sees the request and signal. */
  fetch: SignalFetch;
  /** serve.ts passes the Claude Code AI SDK generator. */
  runHaiku: RunHaiku;
  /** Date.now in serve.ts; tests inject. */
  now: () => number;
  /** join(CLAUDE_PLUGIN_DATA, "density.json"); undefined when the variable is unset or blank. */
  densityFile: string | undefined;
};
