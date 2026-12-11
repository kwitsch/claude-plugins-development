# universal-lint

Mod plus MCP server (plus one user-only on-demand skill). A function-hooks mod sends each Write/Edit to one stdio MCP server per session (server `lint`), which runs the file's standard linter (check-only, never `--fix`/`--format`/`--write`) and keeps all cross-event state in memory. The server answers the edit's `context` or, for a turn's last edits, the `stop` block; the mod runs the idle wake. `mcp_tool` hooks call the server for FileChanged, Stop, SubagentStart, SubagentStop and UserPromptSubmit; the command hook `watch-paths.ts` alone prints the watch list for SessionStart and CwdChanged. A subagent's edits are journaled and linted only at its SubagentStop, and so are the files it changes outside Write/Edit. TypeScript files additionally get a whole-project `tsc --noEmit`. JSON is deliberately excluded (the repo's own tooling already validates it).

## Rules

Path-scoped rules in `.claude/rules/` load when you work on matching files and hold the constraints; most of what looks odd there is deliberate, do not "fix" it:

- Mod, server and lint core (`src/mod/`, `src/mcp/`, `src/shared/`, `src/hooks/`): `lint-file.md`.
- Skill `universal-lint` (`assets/skills/universal-lint/`, driver `src/skills/universal-lint/lint-files.ts`): `skill-driver.md`.
- Tests: `tests.md`.

## No `userConfig` (deliberate, permanent)

- `package.json` has `"claudePlugin": {}` and no `userConfig`: no feature toggle, and none is planned.
- The hook is the entire plugin (read-only linting is its one behaviour); disabling it equals uninstalling it. Per-language opt-out is not installing that linter.
- The marketplace repo's "every feature gets a boolean `userConfig` toggle" rule has an explicit no-toggle exception for this plugin and `universal-format`.

## Pitfalls

- Debug against `src/`, not the built output; never edit a built file.
- The modules under `src/shared/{core,config,tools,edits,handlers}/` must not start work at import: the skill driver inlines them, and a top-level server start or stdin loop there would run in the driver. Keep each entry (`server.ts`, `watch-paths.ts`, `lint-files.ts`) a separate file.
- `pnpm test` runs on `src/` only (no built `plugin/` needed), the mod test `src/mod/register.test.ts` included (vitest plugin, no `claude-tests/`).
- Layout (plugin standard): the mod is `src/mod/register.ts` (the only `$` user), `src/hooks/` holds only the command hook `watch-paths.ts`, the lint core shared by the server, the hook and the skill driver is `src/shared/`.
- A swallowed failure leaves a stderr debug line (`debugLine`, `src/shared/core/debug.ts`) or is a named fallback (`src/shared/core/fs-fallback.ts`); no empty catch, no `oxlint-disable` except the three real-time sleeps in `settle.test.ts`.
