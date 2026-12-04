# CLAUDE.md — graphmind-helper

## Components

- `src/hooks/register.ts` is the function-hooks module and holds every `$` use. It ports the scripts `graphmind setup` installs as `~/.claude/hooks/graphmind-{session,prompt,search}.sh`; keep behaviour in step with them. Decisions and engine facts: `.claude/rules/hooks-module.md`.
- `src/hooks/{terms,nudge,memory,tools}.ts`: pure helpers, no `$` (the engine rejects it outside the module file).
- `src/bin/mcp.ts` + `src/bin/common.ts` + `mcp.template.json`: the MCP wrapper around `graphmind mcp`; its init guard and graphmind's setup side effects: `.claude/rules/mcp-wrapper.md`. `common.ts` is no entry (inlined into `mcp.mjs`).
- The entry `register.ts` never imports `@shared`; inlined helpers may.
- The plugin is a mod and uses graphmind's MCP tools plus two CLI calls; `binaryDirs` lives in `development/shared` (`graphmind-paths`, tested there).

## Tests

- `claude-tests/` is the mod test set: `pnpm test` runs it on the source, `pnpm test:plugin` on the built plugin (same tests, same names).
- `src/bin/mcp.test.ts` (vitest only) tests the pure functions of the MCP wrapper from `src/` with a temp `HOME`.
- Run `pnpm --filter graphmind-helper test:plugin` (needs `claude`) before merge; CI does not.
- Constraints: `.claude/rules/hook-tests.md` (root).
