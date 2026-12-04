# dprint

Plugin parts, each with its own path-scoped rule in `.claude/rules/` (loaded when you work on matching files):

- Skill `dprint` (`assets/skills/dprint/SKILL.md`; actions `init`, `check`, `fmt`, no argument = `fmt`), scripts in
  `src/skills/dprint/`: `skill-scripts.md` (also `findDprint`/`findConfig` resolution, changing `MIN_VERSION`,
  refreshing `dprint-plugins.json`).
- MCP server `dprint-hooks` (format, cwd-tracking and FileChanged hooks) in `src/mcp/`, its watch-list `command` hook in
  `src/hooks/watch-paths.ts` (one file for the two events that call it, named after what it does): `mcp-server.md`; the `hooks.template.json` → `hook-inputs.d.ts` contract (`claude-code-hook-types`): `hook-inputs.md`.
- Function-hooks module `register` (toast when a dprint config exists but dprint cannot run) in `src/hooks/` (entry `register.ts`, helpers inlined into `register.js`):
  `notice-hook.md`.

## Tests

The shared vitest config sets `testTimeout: 30_000` for the files that spawn processes.

Unit tests import `src/`; process tests spawn `plugin/mcp/server.mjs`, `plugin/hooks/watch-paths.mjs` and the three skill scripts. The notice hook's mod tests, `claude-tests/notice.test.ts` (41 cases), run on `src/hooks/register.ts` through `@kwitsch/vitest-plugin-claude-code-mod` (`vitest.config.ts`, `portable: "error"`) and unchanged on the built `register.js` (`pnpm --filter dprint test:plugin`). The 7 notice tests that step the wall clock (the mod reads `Date.now()`, which the kit does not move) stay in `tests/notice.test.ts` on `claude-engine-vitest` because a mod's own `Date.now()` is not moved by `mock.clock` by design ([claude-code-plugin-tooling#203](https://github.com/kwitsch/claude-code-plugin-tooling/issues/203), closed: only `$.clock.now()` follows it); the dependency goes once the mod reads `$.clock.now()`.

`tests/skill.test.ts` pins the `package.json` `description`: line 3 of `assets/README.md` (copied to `plugin/README.md`) must equal it, and regexes fix its phrases (the toast clause, `needs node and dprint >= 0.50 on PATH or in ~/.dprint/bin, or npx).`). A changed description, also a new `MIN_VERSION` in it, needs the README line and those regexes updated.
