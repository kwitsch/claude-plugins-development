import type { SessionEndInput, SessionEndReason, SessionMeasureInput, SessionStartInput, TurnCompleteInput } from "claude-code";

export const START: SessionStartInput = { cwd: "/proj", surface: "terminal", isInteractive: true };
export const DONE: TurnCompleteInput = { turnId: "t1", reason: "answer", answer: "Done.", durationMs: 1, isAborted: false };
export const endOf = (reason: SessionEndReason): SessionEndInput => ({ reason, sessionId: "s", resume: { id: "s" } });
export const OTHER_REASONS: Array<SessionEndReason> = ["resume", "logout", "prompt_input_exit", "other"];
export const ALL_REASONS: Array<SessionEndReason> = ["clear", ...OTHER_REASONS];
export const MEASURED: SessionMeasureInput = { context: { window: 200_000 }, rateLimits: [], changed: ["rateLimits"] };
