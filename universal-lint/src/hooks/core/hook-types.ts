export type Json = string | number | boolean | null | Array<Json> | { [key: string]: Json };

/** One tool's issues, ready to be rendered into the hook's additionalContext. */
export interface Finding {
  /** Name of the tool that reported. */
  tool: string;
  /** What was checked, relative to the project root. */
  target: string;
  /** The tool's raw findings text. */
  text: string;
  /** Absolute directory the tool's relative paths are resolved against. */
  base: string;
}

/** The subset of Claude Code's hook payloads this module reads (PostToolUse, FileChanged, SessionStart, CwdChanged, Stop, SubagentStop). */
export interface PostToolUseHookInput {
  /** Project root the session runs in. */
  cwd: string;
  /** Hook event (`PostToolUse`, `FileChanged`, `SessionStart`, `CwdChanged`, `Stop`, `SubagentStop`); missing in older payloads (treated as PostToolUse). */
  hook_event_name?: unknown;
  /** The session scratchpad directory; files inside it are out of scope. */
  scratchpad_dir?: unknown;
  /** The Claude Code session; FileChanged keys the project-check coverage stamp by it (`coalesceProjectCheck`), and with `agent_id` it names the journal owner (`ownerOf`). */
  session_id?: unknown;
  /** Present only inside a subagent (Agent tool, workflow agent): the agent that made the edit or is stopping. */
  agent_id?: unknown;
  /** Stop/SubagentStop: true when the agent already continued because a stop hook blocked this stop. */
  stop_hook_active?: unknown;
  /** FileChanged: the changed file. */
  file_path?: unknown;
  /** FileChanged: `"change"`, `"add"` or `"unlink"`. */
  event?: unknown;
  /** CwdChanged: the new working directory. */
  new_cwd?: unknown;
  /** Name of the tool that fired the hook (`Write` or `Edit`). */
  tool_name?: unknown;
  /** The tool's input; `file_path` names the written file, `content` is what a Write wrote. Absent for non-tool events. */
  tool_input?: { file_path?: unknown; content?: unknown };
  /** The tool's result; `success: false` marks a failed Write/Edit, `structuredPatch` holds the Edit tool's diff hunks, `originalFile` the content they apply to. */
  tool_response?: { success?: boolean; structuredPatch?: unknown; originalFile?: unknown };
  // oxlint-disable-next-line quality/no-unsafe-dictionary-type -- Claude Code hook payload we do not own; every field is checked before use
  [key: string]: unknown;
}

/** The handlers' result, empty when there is nothing to report. */
export interface HookResult {
  /** The internal carrier of the findings text; how and when it reaches Claude is the caller's delivery (`context`, a stop block or a prompt context). */
  hookSpecificOutput?: { hookEventName: string; additionalContext: string };
}
