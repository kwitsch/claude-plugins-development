# CLAUDE.md — graphmind-helper

## Components

- `src/hooks/register.ts` is the function-hooks module and holds every `$` use. It ports the scripts `graphmind setup` installs as `~/.claude/hooks/graphmind-{session,prompt,search}.sh`; keep behaviour in step with them. Decisions and engine facts: `.claude/rules/hooks-module.md`.
- `src/hooks/terms.ts`: pure helpers, no `$` (the engine rejects it outside the module file).
- `src/bin/mcp.ts` + `src/bin/common.ts` + `mcp.template.json`: the MCP wrapper around `graphmind mcp`; its init guard and graphmind's setup side effects: `.claude/rules/mcp-wrapper.md`. `common.ts` is no entry (inlined into `mcp.mjs`).
- The entry `register.ts` never imports `@shared`; inlined helpers may.
- The plugin is a mod and uses graphmind's MCP tools plus two CLI calls; `binaryDirs` lives in `development/shared` (`graphmind-paths`, tested there).

## Tests

- `claude-tests/` is the mod test set: `pnpm test` runs it on the source, `pnpm test:plugin` on the built plugin (same tests, same names).
- `tests/mcp.test.ts` (vitest only) spawns the built `plugin/mcp/mcp.mjs` with a fake `graphmind` shell script on `PATH` and a temp `HOME`.
- Run `pnpm --filter graphmind-helper test:plugin` (needs `claude`) before merge; CI does not.
- Constraints: `.claude/rules/hook-tests.md` (root).
