---
paths:
  - "*/plugin/hooks/**"
  - "*/hooks.template.json"
  - "*/src/hooks/**"
  - "*/scripts/**"
---

# Rule: verified Claude Code tool-hook and FileChanged behaviour

Facts a plugin author keeps getting wrong. Re-verify with the `live-verify` skill when the Claude Code version changes. Mods engine (`$`) facts: `claude-code-hook-facts.md`.

## Tool hooks

- Subagents: a `command` hook payload carries `agent_id` and `agent_type` only inside a subagent (Agent tool: the agent type; workflow agent: `workflow-subagent`); `session_id` is the parent session's. Exit 2 of an `asyncRewake` hook wakes the **main** conversation, also for a subagent's tool call: route a subagent's findings through `SubagentStop` instead.
- `Stop` and `SubagentStop` (synchronous `command` hooks): exit 2 with stderr makes the stopping agent continue and act on the text; the stop that follows carries `stop_hook_active: true` (also when another plugin's hook caused the continuation, so keep an own marker to block one stop at most once). `SubagentStop` adds `agent_transcript_path`; both carry `last_assistant_message`.
- Hook processes see `CLAUDE_CODE_ENTRYPOINT` (`cli` interactive, `sdk-cli` for `claude -p`), `CLAUDE_CODE_SESSION_ID` and `CLAUDE_PROJECT_DIR`. `claude -p` does not background `async`/`asyncRewake` hooks: a wait inside one delays the turn.

- A Bash command that exits non-zero fires **`PostToolUseFailure`**, not `PostToolUse`. A hook that must see every finished Bash call is wired to both (the output's `hookEventName` must match the event, pass `${hook_event_name}`), and a start/finish pair is keyed by `${tool_use_id}` (Pre and both Post events carry it). Input validators need `PostToolUseFailure` fields (`error`, `is_interrupt`).
- Claude Code's own **Edit** with an empty `new_string` also deletes the line break after `old_string` (with `replace_all`: only occurrences followed by a line break); uniqueness is checked on the unwidened `old_string`. Edits are matched on the LF view of CRLF files and the file's line endings are written back. A hook that returns `updatedInput` must model exactly this.
- Edit's `structuredPatch` (jsdiff) counts only `\n` and `\r\n` as line breaks. Tools that also count U+2028/U+2029 (tsc, eslint), a lone `\r` (eslint, markdownlint) or U+0085 (yamllint) number lines differently below such a character: do not map their line numbers through the patch for that file.
- `updatedInput` replaces the whole tool input; `additionalContext` of PostToolUse/PostToolUseFailure/PreToolUse reaches the model.
- `mcp_tool` hooks call tools of the plugin's MCP server (hook-only tools carry `_meta.ui.visibility: ["app"]`); `${var}` templates that do not exist for an event are an error: no build step checks them (`claude-code-hook-types` types every `${…}` as `string`), review them against the event's fields.

## FileChanged and watchPaths

- FileChanged hooks only ever get `change` and `add` events (never `unlink`). Claude Code watches each listed **file** on its own: a watched file that is unlinked and recreated (editor save, `git checkout`) loses its watch, racily, and the watch count only falls; files created later are never watched.
- `watchPaths` returned by a FileChanged hook is honoured, but re-listing on every event does not repair lost watches.
- A **directory** in `watchPaths` is watched recursively and survives unlink+create, new files and new subdirectories (also on 9P for changes made from WSL), but every event below it reaches the hook: about 100 events per second (3000 files = 35 s of hook backlog), `.git` writes included. Offer it as an opt-in (env var), never as the default.
- SessionStart and CwdChanged `command` hooks can print `watchPaths`; `mcp_tool` hooks of SessionStart are skipped while the server connects.

## Validate

- `claude plugin validate <plugin>` warns `ICON_MISSING` and (for function-hooks modules) "gating hook without .catch" by design; neither is a failure.

## Subagent events and FileChanged (measured with Claude Code 2.1.337)

- A FileChanged event caused by an Agent-tool subagent's Bash carries no `agent_id` (payload keys: `session_id`, `transcript_path`, `cwd`, `prompt_id`, `hook_event_name`, `file_path`, `event`; also for a workflow agent's Bash and for the FileChanged that follows a subagent's Edit); the event cannot be attributed to an agent.
- SubagentStart fires for an Agent-tool subagent and its `agent_id` equals the `agent_id` of that subagent's tool events and of its SubagentStop (same 17-character id, e.g. `aecfc18879e6a7177`, in every one of 12 runs); its payload carries `session_id`, `transcript_path`, `cwd`, `prompt_id`, `agent_id`, `agent_type`, `hook_event_name`. It fires before the subagent's first tool call.
- Workflow agents (`workflow-subagent`): SubagentStart and SubagentStop both fire with the same `agent_id` as the agent's tool events, and `agentId` is set on their Write/Edit (their edits were journaled under the agent and reported at its SubagentStop); 7 runs (Edit 2, Write then Edit 3, Bash 2).
- An interrupted subagent (a background Agent-tool subagent stopped by the parent's TaskStop) does not fire SubagentStop (1 run): its SubagentStart is never paired.
- In `claude -p` a background subagent keeps the process alive: the main Stop fires right after the Agent call returns (before the subagent's first tool call), and the subagent's completion starts a new main turn (`origin.kind: "task-notification"`) with its own UserPromptSubmit and Stop. The main Stop payload carries `background_tasks`.
- Baseline of universal-lint 0.19.3 (no pool), background Agent-tool subagent while the main turn ends, harness `claude -p` (Python files linted by ruff; shellcheck was not installed), 3 runs per case: a lint finding of (a) an Edit in a watched file did not reach the main Stop (the subagent's SubagentStop blocked with it; the FileChanged that followed the Edit delivered nothing to the main session); of (b) a Write then Edit in a file the subagent created did not reach the main Stop (the edits were journaled under the agent, its SubagentStop blocked with it); of (c) a Bash rewrite of a watched file reached the main session in every run and never the subagent (its SubagentStop answered `{}`): when the main turn ends at once its Stop fires before the FileChanged, and the finding is delivered by the main UserPromptSubmit of the task-notification turn after the agent ended; when the main turn first runs `sleep 20` (3 more runs), the main Stop blocked with the `watched.py` finding while the subagent was still running. Workflow agents behaved the same (Edit 2, Write then Edit 3, Bash 2 runs). Not exercised: the 20 s hold and the idle wake (headless `-p` only).
- With universal-lint 0.20.0 (pool), same scenario and harness (`claude -p` 2.1.337), 3 runs per case: (a) did not reach the main session and the subagent's SubagentStop carried the finding; (b) did not reach the main session and the subagent's SubagentStop carried the finding; (c) did not reach the main session (neither the main Stop nor the task-notification UserPromptSubmit) and the subagent's SubagentStop carried the finding; (c2, main turn runs `sleep 20` first) did not reach the main session (the main Stop during the subagent's run answered `{}`) and the subagent's SubagentStop carried the finding; control (main Bash change, no subagent, 2 runs) reported through the main path (the main Stop blocked with the `watched.py` finding). Workflow agents: verified, 7 runs (Edit 2, Write then Edit 3, Bash 2): `subagent_started` fired for the `workflow-subagent`, no finding reached the main session and its SubagentStop blocked with the finding. Not exercised: the 20 s hold and the idle wake (headless `-p` only).
