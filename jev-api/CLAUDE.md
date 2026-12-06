# jev-api

MCP-server-only plugin: the bundled stdio server (`mcp.template.json` key `jev`, entry `src/mcp/server.ts`) has one model-visible tool, `request` (full name `mcp__plugin_jev-api_jev__request`: `state` and a `questions` array of `{ type, instructions, criteria }` with type `noul`, `choice` or `score`, optional `timeout` in seconds and `overflow`; one request, answers as a JSON array in question order, all or nothing). jevfort and taskflow ask Jev only through `request`: renaming it or changing its input or answer shape breaks them.

- No options: the defaults live only in code (`DEFAULT_TIMEOUT_S` 20, `MAX_TIMEOUT_S` 30, `DEFAULT_OVERFLOW` `haiku`) and only a call's `timeout` / `overflow` input overrides them.
- Errors are an `isError` text `request: <reason>` (input errors of a question name it: `questions[<i>]: ...`); a success is the JSON array as text, no `structuredContent`.
- The tool goes through Claude Code's normal permission check: jevfort and taskflow allow their own calls in their `tool.check` over a bare `ask`; model calls are prompted unless allow-listed (`permissions.allow: ["mcp__plugin_jev-api_jev__request"]`).
- Server, defaults, cancellation, config, runtime, System One questions and answers: `.claude/rules/http-mcp-server.md`.
- Haiku answers through the Claude Code AI SDK provider when no Jev variable is set or Jev answers an HTTP error: `.claude/rules/haiku-fallback.md`.
- Oversized states (preflight, overflow modes `error`/`truncate`/`haiku`, learned density in `CLAUDE_PLUGIN_DATA`): `.claude/rules/oversized-state.md`.
- Pure logic sits in non-entry modules under `src/mcp/`; the I/O (fetch, child spawn, clock, density file) is injected through `Deps` (`types.ts`), so vitest covers every path. `server.ts` only calls `startServer()` from `serve.ts` (rule `tsdown-build.md`); the server keeps its own copy of the dual-era envelope (`mcp-dual-era.md`).
- Tests run on the root vitest config (`pnpm --filter jev-api test`: `src/**/*.test.ts`, `test/*.test.ts`) and import `src/` only, never `plugin/`.
- Code was copied from jevfort (types, URL regex, request/timeout race), not imported: plugins ship standalone.
- `test/live.test.ts` has two live blocks (vitest only): one runs only when `JEV_URL` is set in the shell (plus optional `TYPESAFE_API_KEY`, `TYPESAFE_DEFAULT_MODEL`) and sends one real System One request; one runs only with `JEV_API_LIVE_HAIKU=1` and makes one real Claude Code AI SDK Haiku call (it logs elapsed ms). Never put a URL in the repo; `env -u JEV_URL -u JEV_API_LIVE_HAIKU` keeps a run offline, as in CI.
