# CLAUDE.md — graphmind-helper

## Components

- `src/hooks/register.ts`: the function-hooks module (`hooks.json` is `{"modules": ["./register.js"]}`), every `$` use. Hooks: `session.start` (reset, binary toast), `session.end` (reset), `session.compact` (reset after a main-conversation compaction, machine caches kept), `prompt.submit` (briefing on the first prompt, recall on every one, as `context` entries), `tool.call` (one unmatched hook: the once-per-session nudge as `context` on the result of the first search). It ports the scripts `graphmind setup` installs as `~/.claude/hooks/graphmind-{session,prompt,search}.sh` (checked against graphmind on 2026-11-14); keep behaviour in step with them. Its decisions and engine facts: `.claude/rules/hooks-module.md`.
- `src/hooks/terms.ts`: pure helpers (term extraction, nudge rule, output budget `fit`, tool-name resolution, `binaryPaths`). No `$` (the engine rejects it outside the module file).
- `src/bin/mcp.ts` + `src/bin/common.ts` + `mcp.template.json`: the MCP wrapper around `graphmind mcp`; its init guard and graphmind's setup side effects: `.claude/rules/mcp-wrapper.md`.

## Source layout

- Built with the published preset `@kwitsch/tsdown-preset-claude-code` (`tsdown.config.ts`, installed from npmjs like every plugin's, `claudePlugin` forwarded as `manifest`; root rule `.claude/rules/tsdown-build.md`). Entries come from two templates: `hooks.template.json` (`mod`) makes the mod entry `src/hooks/register.ts` ship as `plugin/hooks/register.js` (compressed, not mangled) with `terms.ts` and `@shared/graphmind-paths.js` inlined, and holds every `$` use; `mcp.template.json` (the server `graphmind`) makes the script entry `src/bin/mcp.ts` ship as `plugin/mcp/mcp.mjs` (minified, shebang) with `common.ts` inlined. `hooks/hooks.json` and `.mcp.json` are generated from the templates, never edited; the hand-written `assets/` (`README.md`) is copied into `plugin/`. The build empties `plugin/` first.
- `src/bin/common.ts` is no entry: inlined into `mcp.mjs`; tests import it directly.
- The entry `register.ts` never imports `@shared`; inlined helpers may ([design/decisions.md](../development/wiki/plugins/graphmind-helper/design/decisions.md)).

## Decisions

- Why the plugin is a mod, why MCP tools plus two CLI calls, and where `binaryDirs` lives: [design/decisions.md](../development/wiki/plugins/graphmind-helper/design/decisions.md).

## Tests

One mod test set in `claude-tests/`, run by `pnpm test` (vitest with `@kwitsch/vitest-plugin-claude-code-mod`, `vitest.config.ts`, mod `src/hooks/register.ts`) and by `pnpm test:plugin` on the built plugin (the same 78 tests, same names): `kit.ts` (`setup` stubs for tool list/calls, `process.run`, fs, env, cwd, toast; `both` answers `tool.call` for both runners), `register.test.ts` covers the hooks' behaviour, `terms.test.ts` the term, recall, code, nudge, budget and tool-name rules through the hooks, `built.test.ts` the built bundle's events; constraints: [hook-tests.md](../.claude/rules/hook-tests.md). `tests/mcp.test.ts` (vitest only) imports the pure functions from `src/bin/common.ts` and `src/bin/mcp.ts` and spawns the built `plugin/mcp/mcp.mjs` with a fake `graphmind` shell script on `PATH` and a temp `HOME`. `binaryDirs` is tested in `development/shared/tests/graphmind-paths.test.ts`. `pnpm --filter graphmind-helper test:plugin` (`development/scripts/plugin-test.ts`, needs `claude`; run it before merge, CI does not) runs `claude-tests/` with `claude plugin test` on a temp copy of `plugin/`.
