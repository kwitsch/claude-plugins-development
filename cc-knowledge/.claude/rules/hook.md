---
paths:
  - "src/mod/**"
  - "hooks.template.json"
---

# Reroute hook

A function-hooks module (root rules `plugin-standard.md`, `claude-code-hook-facts.md`, `tsdown-build.md` apply); `register.ts` registers the hook, `reroute.ts` holds the `$`-free spelling check and the target; no hook process, no MCP server.

- One `tool.call` hook with the matcher `{ tool: "Agent" }`. Any spelling of `claude-code-guide` (lowercased, separator runs collapsed to `-`) runs as `cc-knowledge:claude-code-expert`, other arguments kept; every other call passes unchanged. Loop-safe: the target is not a guide.
- Fail-open: no `.catch`, so a throwing hook is skipped and the guide runs un-rerouted. No permission override (`permissionDecision` is not set).
- Tests: `src/mod/register.test.ts` (kit, typed `ToolCallArgs`) and `src/mod/reroute.test.ts` (the spelling table, including the non-string `subagent_type` values the typed kit input cannot carry). A pass-through test compares with `tool_use_id` exempt: the engine adds it to a `$.tool.call` input, the kit does not mint it.
- After a change run `claude plugin validate cc-knowledge/plugin` (the static check is not in the kit): it lists `./register.js hooks: tool.call{tool=Agent}`.
