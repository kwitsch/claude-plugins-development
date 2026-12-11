---
paths:
  - "test/**"
---

# Tests

- Tests run on `src/` only; none reads or spawns the built `plugin/`.
- `test/support/lint-hook.ts` is the shared harness for in-process tests of the modules under `src/shared/`. It is hermetic: `PATH` holds only `bash`, `node` and `git` (symlinked) plus the linter stubs a test adds (`makeEnv().recStub(name, exit)` records `<name> <argv>`, prints `$OUT`, exits; remove the `git` symlink before stubbing `git`, or the stub overwrites the real binary), `HOME` and `CLAUDE_PLUGIN_DATA` are per-test temp dirs, `GIT_CONFIG_NOSYSTEM=1`.
- `src/mod/register.test.ts` is the mod test (`claude-code/testing`, run by the vitest plugin only: no `claude-tests/`, no `test:plugin`); its fake world is `test/support/world.ts`, the wake text is imported from `src/mod/register.ts` and pinned once as a literal in the last test. The root `vitest.config.mts` excludes it.
- A helper used by one file stays local to that file.
