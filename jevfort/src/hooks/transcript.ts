import type { SessionMessage } from "claude-code";

/** The request a turn answers and the steps taken so far. */
export type TurnContext = {
  /** The user's request this turn answers. */
  request: string;
  /** Messages after the request: the turn's steps so far. */
  steps: Array<SessionMessage>;
  /** True when a slash command started the turn: `request` is the command as typed, its skill text is not in the transcript. */
  command?: true;
};
