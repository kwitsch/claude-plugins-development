---
paths:
  - "*/test/**"
  - "*/src/**/*.test.ts"
  - "*/claude-tests/**"
---

# Rule: how plugin tests are built

Complements `hook-caches-and-tests.md` (what a regression test must prove).

- **Two layers.** Unit tests sit beside the module they test (`src/**/<module>.test.ts`; `test/` holds only black-box suites, `test/support/` and fixtures); they import `src/**/*.ts`; a name from an inlined module is imported from its own src file, never re-exported for tests. Tests never read or spawn the git-ignored `plugin/` build output: no manifest, layout, version-pin or spawned-binary tests (the only version-sensitive test is the release decision, `development/scripts/test/ships.test.ts`). The mod tests are the second layer (next bullet).
- **A mod has one test set, under vitest.** Standard (`plugin-standard.md`, model `decide/`): the mod tests are `src/mod/register.test.ts` on `claude-code/testing`, run only by `@kwitsch/vitest-plugin-claude-code-mod` with `portable: "error"` (only the official kit's matchers, serializable inline plugins), importing the constants they assert from `src/`. Stubs take the real engine's shapes (`session.start` returns and gets `cwd`, a `session.compact` has messages, `prompt.submit` answers `{ text }` and is raised with `wait`, `tool.call` answers `{ result }`), and an inline plugin's `register` holds its state itself. Process tests stay in `test/`. Legacy, until the plugin's first change moves it: `claude-tests/*.test.ts` (no `vitest` import, copies of `src/` constants) run under `vitest` and under `claude plugin test` on `plugin/` (`pnpm --filter <name> test:plugin`, `development/scripts/plugin-test.ts`). Exception: `own-call-check.test.ts` in jevfort (`src/hooks/`) and taskflow (`src/mod/`) is a vitest file that drives `tool.check` by hand until the kit can raise a check with a plugin origin (decide: `src/mod/jev/request.test.ts`).
- **Shared fake environment in `test/support/*.ts`.** A plugin with several test files binds the kit once there (`makeKit(options)`) and exports the fakes and helpers; a test file does not copy them.
- **One `setup()` per test.** `on()` after the test's first `$` call throws, and a second `setup()` stacks hooks. Several cases in one test run through state the fake reads at call time (a getter, a shared array that the test mutates), set before the first `$` call.
- **Tables and loops of tests for like cases.** Many paths, prompts or scores belong in a table of rows, one test per row (`for (const c of rows) test(...)`), not in one test that calls `setup()` in a loop.
- **No placeholder tests.** A test with no real assertion (`expect(true)`) does not stay. An assertion that has no equivalent through a hook gets a comment at the nearest test saying what was lost and why.
- **Count after a rewrite.** Compare the number of tests (and assertions) before and after moving tests to a new style; a drop means cases were lost. Say in the commit message what changed on purpose. When the rewrite collapses a dimension (several tools or types into one), also delete each guard of the collapsed code in `src/` and run the unit tests: a guard whose test needed the second item has none left.
- **A failure that appears only in the parallel run** is checked alone first (the plugin's own `pnpm test`, repeated) and then in a second full run, before the test or the code is changed. Say in the report that it was a flake.
- **Docs paths in tests.** CI finds a test's docs reader by the literal path of a changed `*.md`: write a read docs path as a literal, and never put a real docs path in a test that does not read it (build it from parts).
- **Typed fixtures.** Fixtures take the engine's structural types (`SessionMessage`, `tool_use_id`), not loose objects; the type check shows missing fields and an unavailable `lib` method (ES2022 has no `isWellFormed`) as lint errors, fix them in the fixture, not with a cast.
