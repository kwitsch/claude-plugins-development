---
paths:
  - "src/hooks/**"
  - "tests/register.test.ts"
  - "tests/terms.test.ts"
  - "tests/support/**"
  - "claude-tests/**"
---

# Rule: the hooks module (`src/hooks/register.ts` and its helper modules)

- Tool names differ per server: the plugin's own is `mcp__plugin_graphmind-helper_graphmind__gm_*`, a `graphmind setup` server `mcp__graphmind__gm_*`. `resolveTools` matches the `__gm_*` suffix on a server whose name holds `graphmind`, the plugin's own first, so both work.
- Readiness = `gm_status` with `project: <session cwd>` answers (it errors "not registered" otherwise); positive answers are cached for the conversation, negative ones 30 s (the wrapper may register the project a moment later). Tool listing cached 30 s once found (no engine event reports a changed list).
- The briefing waits for the first `prompt.submit`: the MCP server starts concurrently with `session.start`.
- Without the binary the module adds nothing (the toast explains).
- Dedupe: the module adds nothing when the user settings (`~/.claude/settings.json`, or `$CLAUDE_CONFIG_DIR/settings.json` when that is set) name the setup's scripts (read once per conversation).
- `$.tool.call` and `$.process.run` run in-frame (root `claude-code-hook-facts.md`): all of them are awaited inside `prompt.submit`/`tool.call`. Every failure fails open (the prompt or result passes unchanged).
- `textOf` reads an MCP tool result in the order of root `claude-code-hook-facts.md` (a build that read only strings silently added nothing).
- The first-prompt briefing (a `context` entry returned from `prompt.submit`) reaches the model verbatim; the nudge (`context` on a `tool.call` result) reaches it as "tool.call hook additional context".

## Live harness

Keep setup's hooks out with a temp `HOME`, a `CLAUDE_CONFIG_DIR` without them and `--setting-sources project` (see Dedupe). Copying the credentials into a scratch config dir is refused by the auto-mode classifier, so a live re-run needs the user.
