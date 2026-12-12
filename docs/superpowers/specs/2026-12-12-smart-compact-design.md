# smart-compact design

## Intent

Compact the conversation at moments that cost little (cache about to go cold, a turn end), not at the window's edge, and let skills trigger a compaction on purpose.

## Goals

- Toast while the built-in auto-compact is on.
- Tool `compact` for skills and the model.
- Cold cache: compact when the cache has under 10 minutes left and fill >= `cold_cache` % (default 20).
- Turn end without background work: compact at fill >= `weak_limit` % (default 60).
- Turn end, background work or not: compact at fill >= `hard_limit` % (default 95).

## Non-goals

Disabling the built-in auto-compact; asking a model whether a task ended (jevfort does that); an MCP server.

## Constraints

Plugin standard of `decide/` (mod in `src/mod`, `$` only in `register.ts`, vitest-kit tests, zero runtime deps).

## Approaches

1. Mod only (chosen, owner's headless default): the engine API has `$.session.compact`, `session.measure` and `$.tool.register`; no process or MCP server needed.
2. MCP server for the tool: cannot reach the session, so it could not compact. Rejected.
3. Extend jevfort: couples the feature to jev-api. Rejected; the owner asked for a new plugin.

## Decisions (builder's calls, headless)

- "Remaining hours" read as remaining cache time under 10 minutes. A 5-minute cache is due once cold.
- The tool only queues; compaction runs at the next main turn end, then a continue prompt is submitted.
- A limit of 0 turns its rule off; values are clamped to 0..100.
- Background work is tracked with decide's `session.append` tracker (copied; plugins share no code).
