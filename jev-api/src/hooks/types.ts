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

/** A `tool.call` event: the full tool name plus the tool input fields. */
export type ToolCall = { tool: string } & Record<string, Json | undefined>;

/** What a `tool.call` hook resolves: the tool result for the model, or a refusal it reads as an error. */
export type ToolResult = {
  /** The tool's output. */
  result?: unknown;
  /** The error text; the model reads it as an error result (core drops a hook's own `isError`). */
  deny?: string;
} & Record<string, Json>;
