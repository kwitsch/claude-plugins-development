# dprint

Path-scoped rules in `.claude/rules/`: `skill-scripts.md` (skill scripts, `findDprint`/`findConfig` resolution, `MIN_VERSION`, refreshing `dprint-plugins.json`), `mcp-server.md` (MCP server `dprint-hooks` and the `watch-paths` command hook), `hook-inputs.md` (`hooks.template.json` input contract), `notice-hook.md` (function-hooks toast).

## Tests

`src/mod/register.test.ts` (on `claude-code/testing`, fake world in `test/support/world.ts`; the root `vitest.config.mts` excludes it) tests the toast mod through the engine; `src/mod/probe.test.ts` is plain vitest (inlined-copy drift and the worktree `tool_response` path, which a typed kit call cannot carry). No `claude-tests/`, no `test:plugin`.

`src/skills/dprint/skill.test.ts` pins the `package.json` `description`: line 3 of `assets/README.md` must equal it, and regexes fix its phrases (the toast clause, `needs node and dprint >= 0.50 on PATH or in ~/.dprint/bin, or npx).`). A changed description, also a new `MIN_VERSION` in it, needs the README line and those regexes updated.
