import type { Json } from "../shared/basics.js";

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
