/** The rewritten `Write` (`file_path`, `content`) or `Edit` (`file_path`, `old_string`, `new_string`, `replace_all`) input. */
export type UpdatedInput = { file_path: string; content?: string; old_string?: string; new_string?: string; replace_all?: boolean };

/** Hook output: empty (`{}`) to let the event through unchanged, else a notice and, for `format_pre`, the rewritten tool input. */
export type HookResult = {
  /** Output for the hook's event; absent when the hook has nothing to say. */
  hookSpecificOutput?: {
    /** The event the output belongs to (`PreToolUse`, `PostToolUse` or `UserPromptSubmit`). */
    hookEventName: string;
    /** Replacement for the whole `Write`/`Edit` tool input (`format_pre` only). */
    updatedInput?: UpdatedInput;
    /** Notice to the model: a reformat it did not make itself. */
    additionalContext: string;
  };
};
