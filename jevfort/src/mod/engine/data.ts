import type { EngineInterface as Engine, SessionMessage, ToolCallResult } from "claude-code";

/** A command of `$.command.list()`. */
export type CommandInfo = Awaited<ReturnType<Engine["command"]["list"]>>[number];

/** A tool of `$.tool.list()`. */
export type ToolInfo = Awaited<ReturnType<Engine["tool"]["list"]>>[number];

/** What `$.session.messages` answers: the rows, or the deny of a hook above. */
export type SessionMessages = Array<SessionMessage> | { deny: string };

/** What `$.tool.call` answers. */
export type ToolResult = ToolCallResult;

/** The `$.model.complete` request. */
export type CompleteRequest = Parameters<Engine["model"]["complete"]>[0];
