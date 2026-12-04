---
paths:
  - "tests/**"
---

# Tests

- `tests/support/lint-hook.ts` is the shared harness. It is hermetic: `PATH` holds only `bash`, `node` and `git` (symlinked) plus the linter stubs a test adds (`makeEnv().recStub(name, exit)` records `<name> <argv>`, prints `$OUT`, exits; remove the `git` symlink before stubbing `git`, or the stub overwrites the real binary), `HOME` and `CLAUDE_PLUGIN_DATA` are per-test temp dirs, `GIT_CONFIG_NOSYSTEM=1`, and the built `plugin/mcp/server.mjs` is driven per run.
- `run(file)` sends a Write/Edit payload, `runEvent(payload)` any other event; both drive one-shot through `tests/support/call-server.ts` (one server, its session key, the event's tool calls). The watch list runs through the built `plugin/hooks/watch-paths.mjs`. `RunOptions.toolName`/`toolResponse` shape Edit payloads (`structuredPatch` hunks drive the edit-range gate).
- Tests that need state across calls (journal, digests, outbox, keys, worktree scope) use `LintEnv.server()`: one long-lived server client per test. Use it, not `run`, whenever the order of calls is the thing under test.
- A test that depends on a quiet-time hold never waits for it: `settle-process.test.ts` starts its server with a hold far longer than the test and ends it with `reports()`, which moves the server's `Date.now()` through the preload `tests/support/skew-clock.ts`; a stub linter that must stop between two events waits for a file the test creates, not for a delay. A fixed short hold is flaky under load.
- A helper used by one file stays local to that file.
- Large stdin: the server reads JSON-RPC lines, so `core.test.ts` sends the 512 KB payload as one keyed `file_edited` call. Late stdin: `watch-paths.mjs` reads its payload asynchronously, and `file-detection.test.ts` drives it with an async `spawn` that writes the payload 100 ms after the spawn, the case a synchronous fd-0 read drops with EAGAIN; `spawnSync` with `input` cannot show it.
