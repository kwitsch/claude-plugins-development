# rc-enhancement

Command-hook plugin (no mods module, no skills/agents, no `userConfig`). Two fixed, always-on parts of one interaction contract:

- `session-start.ts`: a matcher-less `SessionStart` hook that answers the `CRITICAL RULE` (AskUserQuestion contract plus an `Output format` section: no self-answered questions, a heading line ending in a colon and a bullet list instead) as `hookSpecificOutput.additionalContext`. No matcher on purpose: `/clear` and `/compact` wipe context like a fresh start and must re-inject.
- `stop.ts`: a `Stop` hook that blocks the end of a main-session turn once (`{ decision: "block", reason }`) when the answer's last paragraph holds a question (`?` followed by whitespace or the end, outside code fences, inline code and `>` quotes).

Constraints:

- Line 1 of each hook source stays `#!/usr/bin/env node`.
- The block `reason` (`REASON` in `stop.ts`) names the `CRITICAL RULE` and its `Output format` section of the session-start text and stays short: keep the wording in both files in step (a test checks the token on both sides).
- Subagents are never gated: the hook returns silently when the payload carries `agent_id`; `SubagentStop` is not wired. It also returns silently on `stop_hook_active` (at most one block per stop, also when another plugin's hook caused the continuation), on a missing `last_assistant_message` and on an unreadable payload (fails open).
- The rule stays in the session-start text, not only in the Stop reason: a rule that is absent until a violation makes the model violate far more often, and each retry costs a full request. Not a mods module.
- Never re-add the gate to `coding-toolbox` or the rule hook to kwitsch/claude-plugins.
- After a hooks change run `claude plugin validate rc-enhancement/plugin` and a live `claude -p --plugin-dir`.
