export interface McpToolHookInputs {
  "plugin:dprint:dprint-hooks": {
    "bash_finished": { "agent_id": string; "cwd": string; "hook_event_name": string; "scratchpad_dir": string; "session_id": string; "tool_use_id": string };
    "bash_started": { "agent_id": string; "cwd": string; "scratchpad_dir": string; "session_id": string; "tool_use_id": string };
    "cwd_changed": { "agent_id": string; "new_cwd": string; "session_id": string };
    "drain_notices": { "agent_id": string; "cwd": string; "hook_event_name": string; "session_id": string };
    "file_changed": { "agent_id": string; "cwd": string; "event": string; "file_path": string; "scratchpad_dir": string; "session_id": string };
    "file_written": { "agent_id": string; "cwd": string; "scratchpad_dir": string; "session_id": string; "tool_input": { "file_path": string } };
    "format_pre": { "agent_id": string; "cwd": string; "scratchpad_dir": string; "session_id": string; "tool_input": { "content": string; "file_path": string; "new_string": string; "old_string": string; "replace_all": string }; "tool_name": string };
    "worktree_entered": { "agent_id": string; "session_id": string; "tool_response": { "worktreePath": string } };
    "worktree_exited": { "agent_id": string; "session_id": string; "tool_response": { "restoredCwd": string } };
  };
}
