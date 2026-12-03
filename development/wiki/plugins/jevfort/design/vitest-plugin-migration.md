# Mod tests on the vitest plugin (0.14.3)

The constraint is in `.claude/rules/hook-tests.md` (one test set per migrated plugin) and `jevfort/CLAUDE.md` (layout); the tests are `jevfort/claude-tests/*.test.ts`, the shared fake environment `jevfort/claude-tests/kit.ts`.

## What moved

`tests/{register,candidates,cache,phase3,effort-fixture,jev,policy}.test.ts` and `tests/support/kit.ts` went to `claude-tests/` and import only `claude-code/testing`; the legacy `claude-engine-vitest` is no longer a dependency of jevfort. The old `claude-tests/register.test.ts` (8 binary-only tests) is gone: every case in it exists in the merged set. `tests/` keeps `manifest.test.ts` and `pure.test.ts` (five pure-function tests that import `src/`, which a file under `claude plugin test` cannot, plus a drift test for the two names copied into `claude-tests/world.ts`). `claude-tests/fixtures/effort-scores.ts` replaced `tests/fixtures/effort-scores.json` (a test file under `claude plugin test` imports code files only); the two step fixtures stay in `tests/fixtures/` for `scripts/step-calibrate.ts`.

Counts: 381 tests under vitest before (373 mod tests, 8 manifest); 376 after (361 in `claude-tests/`, 15 in `tests/`): minus 7 deliberate (below), plus 2 drift tests. Under `claude plugin test` 361 (before: 8).

## What the engine refused (test-side fixes)

- One stub per event (`on("x") registered twice`): the legacy kit stacked stubs. `setup` stubs each event once; `over(event, fn)` puts a test's hook ahead of it (observe, answer, or `next(e)`), `below(fn)` answers a tool call that is not the request tool's, `overridable` is the same for a helper with its own world (`chatSetup` in `cache.test.ts`). A streaming stub (`turn.step`) is never wrapped.
- `tool.check` stubs beneath the mod: the engine checks the mod's own `$.tool.call` (the request to Jev) too; `beneathCheck(answer)` allows the request tool, a test's own `Agent` call is allowed explicitly.
- Result and input shapes: `session.start` gets and answers `cwd`, `session.end` `{ sessionId }`, `turn.complete` full input and `{ text: "" }`, `prompt.submit` `{ text }`, `session.compact` at least one message, a tool stub `{ result }` or `{ deny }` (a `{ value: { result } }` stub belonged to the legacy kit). A `$.tool.call` of the test resolves to `{ ref, result }`: `toMatchObject`.
- `mock.env` copies its variables under the engine: `setup` answers `env.get` itself, reading `env` at call time.
- Data that is not plain (a `toJSON` that throws in a `session.messages` row) is refused by the engine: "old rows are never serialized" has no test; the 8-entry cap does.
- Options of the wrong type never reach the mod (the engine checks `userConfig`): the seven rows `routing: "model" | "off" | "effort" | "false" | "" | 0 | null` are gone; `options.routing !== false` only guards an absent value.
- `clock.sleep` of a stub: `mock.clock`'s own `clock.sleep`, not `$.clock`. An inline plugin's `register` is a method (`register(on) { ... }`) with no outer variable (a refused store or clock is one: `plugins: [{ name, tier: "prepend", register(on) { ... } }]`).
- The default test timeout is 5 s; the 120-row calibration tests fit in it.

## Blocked under vitest (draft PR)

- The plugin's sandbox check refuses `src/hooks/register.ts` (73874 characters, above the 65536 `checkMod` limit; the built `register.js` is 42477): every test of `claude-tests/` fails under `vitest` while all 361 pass under `claude plugin test`. Not switched off with `strictSandbox: false` (it would drop the whole check). Run against the built `plugin/hooks/register.js` instead (a throwaway config with `mod: "./plugin/hooks/register.js"`, not committed): 355 of 361 pass, the six below fail.
- Six tests need a hook ahead of a mock's stub with closures (`over("clock.now" | "clock.after" | "store.get")` through `setup(..., { wrapMocks: true })`, `chatSetup(..., true)`): the engine takes a wrapper around `on` for `mock.clock`/`mock.store`, the vitest mocks throw `mock: pass the test's own on`. They stay in the engine-valid form.
- Both are tooling issues (see the log entry); the vitest plugin is also laxer than the engine in four ways that were checked and avoided here (a second stub, an option of the wrong type, `clock.set` backwards, `mock.env` read live).

## Time

jevfort's `Date.now()` use is a fallback (`$.clock.now().catch(() => Date.now())`); every read of the clock goes through `$.clock.now()`, which follows `mock.clock`. No test needs a controlled `Date.now()`, so tooling#203 does not touch jevfort. The two wall-clock performance bounds (`performance.now`, 500 ms) in `candidates.test.ts` stay as before.
