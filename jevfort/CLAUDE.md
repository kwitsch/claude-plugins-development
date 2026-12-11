# CLAUDE.md — jevfort

Mods-API plugin: one TypeScript function-hooks module (`src/mod/register.ts`) and the `$`-free modules under `src/mod/**`; it registers no tool and has no skills, agents, command hooks or MCP servers. A port of nim-f/jev-pilot (<https://github.com/nim-f/jev-pilot>, version 0.5.0, commit 90cc1f1, directory `hooks/`). Upstream has no LICENSE file; it is credited in `assets/README.md`.

Part rules (load with their files): `.claude/rules/register-hooks.md` (hooks, `$` use, engine pitfalls), `.claude/rules/cache-compact.md` (cache countdown, auto-compact, context-fill compaction, known limits), `.claude/rules/effort-routing.md` (effort estimate).

## Differences from upstream

- No modes: jevfort is on while the plugin is enabled; every "apply only when active" guard is unconditional.
- No permission gate (risk and in-scope questions, `gate` option, thresholds): `tool.check` only approves Jev's own vetted calls, jevfort's own jev-api request and writes into the session scratchpad.
- Jev is asked only through jev-api's tool `mcp__plugin_jev-api_jev__request` (a tool of jev-api's bundled MCP server, needs jev-api >= 0.8.0; from 0.9.0 Haiku answers through the Claude Code AI SDK provider, which starts a `claude` child of that server, instead of a hand-spawned `claude -p`; upstream sends its own HTTP request): `askJev` raises one `$.tool.call` with all questions of the decision (one System One request), all or nothing, and reads the real MCP result (`resultText`: `deny`, `isError`, then `text`, a string `result` or the text parts). Each call passes its budget as jev-api's `timeout` (values: `register-hooks.md`), so jev-api stops waiting when jevfort does, not after its default 20 s. The tool goes through Claude Code's permission check: `tool.check` allows jevfort's own calls of it over a bare `ask` (never a `deny` or a rule's `ask`) (jev-api's timeout and cancel: `jev-api/CLAUDE.md`).
- jevfort makes no network request and reads no endpoint or key: those are jev-api's environment (`TYPESAFE_API_KEY`, `TYPESAFE_BASE_URL`, `JEV_URL`, `TYPESAFE_DEFAULT_MODEL`). With none of the first three set jev-api answers through Haiku; `askJev` reads them once per turn (`haikuPath`) and then uses the longer Haiku budget. No `userConfig` entry for any of it.
- jev-api is a declared plugin dependency (`claudePlugin.dependencies: ["jev-api"]` in `package.json`, bare name, no version range): Claude Code keeps jevfort disabled while jev-api is missing or disabled. At runtime `jevMissing(io)` looks the request tool up once per turn, and again 5 s after a listing that lacked it (jev-api's server can connect after the session started; lifecycle: `register-hooks.md`). While it is missing (also with a jev-api that lists `batch` or only `noul`/`choice`/`score`) jevfort is inactive: every hook passes through untouched (also the scratchpad-write allow) except the render hooks and the Jev-free cache countdown and auto-compact.
- Coupling: jevfort relies on jev-api's `request` name, input and answer shape (defined in `jev-api/CLAUDE.md`); no code is imported. The runtime check catches a renamed tool; changed shapes surface as `askJev` errors and the fallback to Claude Code's own behaviour.
- Every `$` use and every `on(...)` call lives in `src/mod/register.ts` (engine rule); the rest of `src/mod/**` is `$`-free and works on an `Io` of closures that register.ts builds per hook call (`register-hooks.md`): `askJev`, `jevMissing`, the `turn.step` body, `buildCandidates`, `summarizeResult`, the cache countdown and the context compaction.
- Effort: the turn's effort comes from Jev's effort estimate (`effort-routing.md`), not from upstream's difficulty->effort mapping. `routing` is a boolean (`options.routing !== false`; Claude Code type-checks `userConfig` before loading, so a non-boolean value keeps the module from loading; the fallback only covers an absent value): `false` turns off the step-0 effort estimate and the band's effort row, not the cache countdown or the bypass. `stepEffort` (`=== true`, default off): per-step estimates, see `effort-routing.md`.
- Effort band: a `ui.render` hook on `AbovePrompt` (details: `register-hooks.md`).
- Output: nothing on the status line (no `$.ui.status`). The only output is one debug-log line per effort estimate, written by `debugEffort` through `$.ui.log(text, { to: "debug" })` (returns nothing; with `claude --debug`: `[jevfort] $.ui.log (to debug): effort <model>: session <e> → <chosen> · <source>`).
- From HeyCubit/effortless (`hooks/register.tsx`): the effort band, cache countdown and auto-compact (`cache-compact.md`). Not ported: its settings panel, Handoff, cold band, swamp/limit alerts and the other bar features.

## Standing user decisions (do not re-open in reviews)

- No mode switch and no Bash or permission gate: on/off is enabling or disabling the plugin.
- `tool.check` never turns a verdict into `ask` or `deny`: a hook's `ask` brought prompts and classifier refusals back in auto mode. It returns Claude Code's verdict or turns a mode's bare `ask` into `allow` (`settled` names what is never loosened).
- Jev's own vetted calls are approved over a mode's bare `ask`, as upstream does. An `ask` on a `Read` stays.
- The scratchpad allow covers `Edit`/`Write`/`NotebookEdit` only, in every permission mode; a Bash write into the scratchpad keeps Claude Code's verdict.
- Effort decisions: `effort-routing.md`; compaction decisions: `cache-compact.md`.

## Pause after a timeout

`askJev` keeps a module-level pause (`jevPause`): a timeout (only a timeout, a fast failure costs nothing; jevfort's own clock, or jev-api's `timeout after <n>ms` error when that ends first, as Haiku's 14 s does before the 15 s budget) stops all Jev requests for `PAUSE_MS` 30 s, doubling per further timeout up to `MAX_PAUSE_MS` 10 min; the first call after the pause is the probe, any success resets it. The pause ends when the clock reads earlier than the last timeout (a new session, a test).

## Tests

One test set, all under vitest (`pnpm --filter jevfort test`): the kit tests `src/mod/*.test.ts` and `src/mod/cache/countdown.test.ts` run on `claude-code/testing` through `@kwitsch/vitest-plugin-claude-code-mod` (`portable: "error"`, `strictSandbox: { size: false }`, the manifest's `userConfig` defaults as options), the fake environment is `test/support/*.ts` (`setup`, `behaviors`, `engine`, typed fixtures), the scored-effort fixture `test/fixtures/effort-scores.ts`. Unit tests sit beside their module. Exception: `src/mod/own-call-check.test.ts` is a vitest file on `register.ts` that drives `tool.check` by hand (the kit cannot yet raise a check with a plugin origin). A kit deviation worked around in the tests: `command.run` stubs answer `COMMAND_RAN` (`test/support/engine.ts`, tooling issue 266). Standard: root `.claude/rules/hook-tests.md`.
