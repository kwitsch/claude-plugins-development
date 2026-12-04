export type Json = string | number | boolean | null | Array<Json> | { [k: string]: Json };

/** One tool call of an assistant message, with its outcome once known. */
export type ToolUse = {
  /** The call's id. */
  tool_use_id: string;
  /** The tool name. */
  tool: string;
  /** The call's input. */
  input: Record<string, Json>;
  /** The result text, once the tool ran. */
  text?: string;
  /** Whether the tool failed. */
  isError?: boolean;
};

/** One tool result of a user message. */
type ToolResultRow = {
  /** The call it answers. */
  tool_use_id: string;
  /** The result text. */
  text: string;
  /** Whether the tool failed. */
  isError: boolean;
};

/** A transcript row as the session transcript lists it (the fields this plugin reads). */
export type SessionMessage = {
  /** Who wrote it. */
  role: "user" | "assistant";
  /** Its text. */
  text: string;
  /** The assistant's tool calls (empty for a user row). */
  toolUses: Array<ToolUse>;
  /** A user row's tool results. */
  toolResults?: Array<ToolResultRow>;
};

/** The request a turn answers and the steps taken so far. */
export type TurnContext = {
  /** The user's request this turn answers. */
  request: string;
  /** Messages after the request: the turn's steps so far. */
  steps: Array<SessionMessage>;
  /** True when a slash command started the turn: `request` is the command as typed, its skill text is not in the transcript. */
  command?: true;
};

