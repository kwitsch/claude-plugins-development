---
paths:
  - "src/mcp/haiku.ts"
  - "src/mcp/jev.ts"
  - "src/mcp/answer.ts"
---

# jev-api Haiku fallback

## When Haiku answers

- After input validation, if none of `TYPESAFE_API_KEY`, `TYPESAFE_BASE_URL`, `JEV_URL` is non-blank: `answerRequest` calls `askHaiku` with the state cut to 150000 characters (`HAIKU_MAX_CHARS`); no preflight, no density file.
- A configured Jev that answers an HTTP error status (4xx or 5xx, not the 400 context refusal, which follows the overflow mode) is taken over by Haiku: `answerJev`'s `takeOver` gives it the call's timeout less the time since the call started (`deps.now`).
  - No time left: the HTTP error with `no time left for the Haiku fallback`.
  - An abandoned call is not handed over.
  - Haiku fails too: `request: HTTP <status>: <reason>; fallback: <reason>` (only texts starting `request: fallback: ` are rewritten).
- A timeout, a network error or an invalid endpoint stays an error.

## The `claude -p` child (`spawnClaude`)

- argv: `HAIKU_ARGV_BASE` = `-p`, `--model claude-haiku-5-5`, `--output-format json`, `--system-prompt <HAIKU_SYSTEM>`, `--tools ""` (no built-in tools), `--strict-mcp-config` (no MCP servers), `--setting-sources project` (no user/local settings, so no user plugins), `--disable-slash-commands`, `--no-session-persistence`; `askHaiku` appends `--json-schema <haikuSchema(questions)>` per call.
- Left out on purpose: `--bare` (it reads auth only from `ANTHROPIC_API_KEY` or `apiKeyHelper`, never the OAuth/keychain login) and `--max-turns` (structured output may need an extra internal turn; the deadline limits the run).
- cwd: a private 0700 directory made once per process (`mkdtempSync(join(tmpdir(), "jev-api-haiku-"))`), removed on `process` `exit`. Never the shared tmpdir: with `--setting-sources project` the cwd's `.claude/settings.json` hooks, `env` and `apiKeyHelper` apply under `-p` without a trust check.
- The prompt goes in on stdin (a 150000-character state does not fit one 128 KiB argument).
- env: a copy of `process.env` without `CLAUDECODE` and with `JEV_API_HAIKU_CHILD=1`. Recursion guard: with `JEV_API_HAIKU_CHILD` set in the server's own environment, `askHaiku` answers `fallback: refusing to start Haiku inside a jev-api Haiku child` and spawns nothing.
- Kill: `spawn`'s `signal` = `AbortSignal.any([AbortSignal.timeout(timeoutMs), callSignal])` with `killSignal: "SIGKILL"`; `aborted` (call signal, checked first) and `timedOut` record which fired. stdout is capped at `MAX_BODY_BYTES` (1 MiB; over it the child is killed, `tooLarge`), stderr keeps 2000 characters. A spawn error resolves with `spawnError` (`ENOENT`); `spawnClaude` never rejects.
- Auth: the child uses the session's login (OAuth/keychain or `ANTHROPIC_API_KEY` in the environment); auth only from an `apiKeyHelper` in user settings does not reach it.
- Measured start-up: 3711 ms for one noul, one choice and one score question (live check `JEV_API_LIVE_HAIKU=1`, 2026-12-05, `claude --version` 2.1.337). jevfort's 15 s / 14 s Haiku budgets stay; a retune is a follow-up.

## Reading the reply

In this order:

1. `aborted` → `request: the call was abandoned`, no `fallback:` prefix (user decision: abandon is outside the Haiku error rule).
2. `timedOut` → `fallback: timeout after <ms>ms`.
3. `spawnError` `ENOENT` → `fallback: claude CLI not found on PATH`; another → `fallback: <code>`.
4. `tooLarge` → `fallback: Haiku's reply was too large`.
5. stdout not a JSON object: exit 0 → `fallback: claude's output was not JSON`; else `fallback: claude exited <code>: <stderr cut to 300>`.
6. `is_error: true` → `fallback: <result cut to 300>`.
7. Body: `structured_output` when it is an object, else `result` with a code fence stripped.
8. `checkAnswer` per question; a missing or invalid answer → `fallback: Haiku's reply had no valid <type> answer for questions[<i>]`. Never a made-up answer.

## The schema (`haikuSchema`)

- `{ answers: { q0, q1, ... } }`, all required, no extra properties. noul: `type` const and `noul` 0..1. choice: `type` const, `choice` enum of the option names, `confidence` 0..1, `probabilities` with every option required (0..1). score: `type` const, `score` 0..levels-1, `confidence` 0..1, `probabilities` `"0"`..`"<levels-1>"` required (0..1).
- Over 100000 UTF-8 bytes of schema (255 long option names; bytes, not UTF-16 units, because one argv string is limited to 128 KiB) the generic `{ answers: object }` schema is used; `checkAnswer` still enforces the exact shape.

## Calibration toward Jev (keep all three)

1. `HAIKU_SYSTEM` ends with a calibration paragraph: use the full noul range, spread probabilities, lowest level that fully handles the case, no whole-number scores.
2. `checkAnswer` ignores Haiku's own `score` (it rounds toward whole levels) and derives it as the mean level index of the normalized probabilities, like Jev's expected value; probabilities normalized to sum 1.
3. `noul` is stretched in logit space by `NOUL_STRETCH` 2.5 (`stretch`).

Scope: only the effort rubric and the mechanical question were measured. The stretch also applies to every other `noul` (jevfort's take/done/single-action questions), unmeasured. Not calibrated: `choice` (probabilities only normalized to sum 1) and the 4-level difficulty rubric. Measurements are noisy: treat small differences as noise.
