# decide

- The mod depends on jev-api's `mcp__plugin_jev-api_jev__request` tool and widget-space's `mcp__widget-space__set_widget` contract. Keep those integrations compatible; their tool names and payload shapes are shared interfaces.
- `src/types/decide.d.ts` (shipped as `.claude-plugin/types.d.ts`) is a shipped contract consumed by taskflow. Update the consumer and its tests when changing that contract.
- `claude -p` runs in headless mode. Model-originated `AskUserQuestion` calls are denied while headless mode is on; decide's own user-question flow is separate.
- Keep the implementation and user-facing behavior in the source and tests; avoid duplicating code-derived state-machine details here.
