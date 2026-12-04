---
paths:
  - "tests/**"
---

# Tests

- Tests run on `src/` only; none reads or spawns the built `plugin/`.
- `tests/support/lint-hook.ts` is the shared harness for in-process tests of the modules under `src/hooks/`. It is hermetic: `PATH` holds only `bash`, `node` and `git` (symlinked) plus the linter stubs a test adds (`makeEnv().recStub(name, exit)` records `<name> <argv>`, prints `$OUT`, exits; remove the `git` symlink before stubbing `git`, or the stub overwrites the real binary), `HOME` and `CLAUDE_PLUGIN_DATA` are per-test temp dirs, `GIT_CONFIG_NOSYSTEM=1`.
- A helper used by one file stays local to that file.
