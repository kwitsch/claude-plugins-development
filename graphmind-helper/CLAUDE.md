# CLAUDE.md — graphmind-helper

## Components

- `src/mod/register.ts` is the mod and holds every `$` use. It ports the scripts `graphmind setup` installs as `~/.claude/hooks/graphmind-{session,prompt,search}.sh`; keep behaviour in step with them. Decisions and engine facts: `.claude/rules/hooks-module.md`.
- `src/mod/{terms,nudge,memory,tools}.ts`: pure helpers, no `$` (the engine rejects it outside the module file).
- `src/bin/mcp.ts` + `src/bin/common.ts` + `mcp.template.json`: the MCP wrapper around `graphmind mcp`; its init guard and graphmind's setup side effects: `.claude/rules/mcp-wrapper.md`. `common.ts` is no entry (inlined into `mcp.mjs`).
- The entry `register.ts` never imports `@shared`; inlined helpers may.
- The plugin is a mod and uses graphmind's MCP tools plus two CLI calls; `binaryDirs` lives in `development/shared` (`graphmind-paths`, tested there).

## Tests

- Mod tests are `src/mod/register.test.ts` and `src/mod/recall.test.ts` on `claude-code/testing` (fake world and helpers in `test/support/`), run by `@kwitsch/vitest-plugin-claude-code-mod` with `portable: "error"`; the root `vitest.config.mts` excludes both. `test/support/tools.d.ts` adds `Grep` and `Glob` to the typed built-in tools (the generated typings of Claude Code 2.1.337 list neither; the nudge still handles them). No `claude-tests/`, no `test:plugin`.
- `src/bin/mcp.test.ts` tests the pure functions of the MCP wrapper from `src/` with a temp `HOME`.
- A failed settings.json read and a failed binary lookup leave a debug line (`$.ui.log(text, { to: "debug" })` through `debug`); no catch is empty.
- Constraints: `.claude/rules/hook-tests.md` (root).
