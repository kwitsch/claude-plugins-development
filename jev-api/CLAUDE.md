# jev-api

Mods-only plugin: a function-hooks module that registers one tool, `request` (`mcp__jev-api__request`: `state` and a `questions` array of `{ type, instructions, criteria }` with type `noul`, `choice` or `score`, one request, answers as a JSON array in question order, all or nothing), and answers it. jevfort asks Jev only through `request`: renaming it or changing its input or answer shape breaks jevfort.

- Every owned call is answered: a registered tool that no hook answers fails, so never call `next(e)` for `request`, and the hook catches its own throws (a refused `$.env.get`) to answer them too. Every other tool goes to `next(e)`.
- Errors are `{ deny: "request: <reason>" }` (input errors of a question name it: `questions[<i>]: ...`).
- The request goes through the bundled MCP server (`mcp.template.json` key `http`), which enforces the timeout and cancels; `$.http.fetch` is only the fallback: `.claude/rules/http-mcp-server.md`.
- Hook sources, registration, System One input limits: `.claude/rules/hooks-source.md`.
- Haiku answers when no Jev variable is set or Jev answers an HTTP error: `.claude/rules/haiku-fallback.md`.
- Oversized states (preflight, overflow modes `error`/`truncate`/`haiku`, learned density): `.claude/rules/oversized-state.md`.
- Engine static-check pitfalls (no `any`, no `import()`, no bare `$.<noun>`, also in every module inlined into `register.js`; run `claude plugin validate jev-api/plugin` after every hooks change): root `.claude/rules/claude-code-hook-facts.md`. Test standard: root `.claude/rules/hook-tests.md`.
- Mod tests live in `claude-tests/` and import only the kit modules in `claude-tests/` (`kit.ts`, `readers.ts`, `shapes.ts`) and `claude-code/testing` (a file under `claude plugin test` cannot import from `tests/`); `tests/kit-drift.test.ts` holds `kit.ts` equal to `tests/support/questions.ts`. The engine takes one hook per event for a test: `setup` has options for a test that needs its own `env.get`, `clock.*` or `tool.register`; a test that switches an env variable between calls answers `env.get` from the live object (`mock.env` copies it under `claude plugin test`).
- Code was copied from jevfort (types, URL regex, request/timeout race), not imported: plugins ship standalone.
- `tests/live.test.ts` has a live smoke block (vitest only) that runs only when `JEV_URL` is set in the shell (plus optional `TYPESAFE_API_KEY`, `TYPESAFE_DEFAULT_MODEL`); never put a URL in the repo. In a shell with `JEV_URL` set a plain test run sends one real request (a `noul`, a `choice` and a `score` question); `env -u JEV_URL` keeps it offline, as in CI.
