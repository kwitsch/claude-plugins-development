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

## Claude Code AI SDK provider (`generateClaude`)

- Uses `ai` `generateText` with `ai-sdk-provider-claude-code` and the pinned model `claude-haiku-5-5` and `Output.object({ schema })`; the schema is question-specific and validated again by `checkAnswer`.
- The provider runs with no tools, `strictMcpConfig: true` (no user or managed MCP servers), the calibration text as `systemPrompt` (not mixed into the user turn), no filesystem setting sources, no persisted session and a private temporary working directory. Its subprocess environment removes `CLAUDECODE` and sets `JEV_API_HAIKU_CHILD=1`.
- The shipped plugin has no `node_modules`, so the Agent SDK cannot find its own native binary: `findClaude` (`claude-path.ts`) passes `pathToClaudeCodeExecutable` from `CLAUDE_CODE_EXECPATH`, else `claude` on `PATH`; if neither is found the SDK error becomes the `fallback:` reason. Only the built server shows this (unit tests run with `node_modules`): smoke-test `plugin/mcp/server.mjs` over stdio after a change.
- The prompt is passed as a normal AI SDK prompt; no handwritten CLI argument construction or JSON-envelope parsing remains.
- `AbortSignal.any([AbortSignal.timeout(timeoutMs), callSignal])` (built once, in `askHaiku`) stops a timed-out or abandoned generation. The `spawnClaudeCodeProcess` hook passes the SDK's forwarded `signal` to `spawn`, so Node kills the child once the SDK's graceful close has run, and keeps a handle to each child: `stopHaiku` (process exit) SIGKILLs live children. The private directory is removed in `finally` and on process exit; a failing removal is swallowed and retried at shutdown.
- Authentication uses the existing Claude Code session through the Agent SDK provider.

## Reading the reply

In this order:

1. An abandoned call → `request: the call was abandoned`, no `fallback:` prefix (user decision: abandon is outside the Haiku error rule).
2. A deadline → `fallback: timeout after <ms>ms`.
3. Any other AI SDK/provider error → `fallback: <error message>`.
4. `checkAnswer` validates each structured answer; a missing or invalid answer → `fallback: Haiku's reply had no valid <type> answer for questions[<i>]`. Never a made-up answer.

## The schema (`haikuSchema`)

- `{ answers: { q0, q1, ... } }`, all required, no extra properties. noul: `type` const and `noul` 0..1. choice: `type` const, `choice` enum of the option names, `confidence` 0..1, `probabilities` with every option required (0..1). score: `type` const, `score` 0..levels-1, `confidence` 0..1, `probabilities` `"0"`..`"<levels-1>"` required (0..1).
- The structured schema requires every question and rejects additional properties; above 100000 bytes of JSON schema (`SCHEMA_MAX_BYTES`; the Agent SDK passes it as one `--json-schema` argument and Linux caps one argument at 128 KiB) a generic `{ answers: record }` schema is used and `checkAnswer` validates every answer.

## Calibration toward Jev (keep all three)

1. `HAIKU_SYSTEM` ends with a calibration paragraph: use the full noul range, spread probabilities, lowest level that fully handles the case, no whole-number scores.
2. `checkAnswer` ignores Haiku's own `score` (it rounds toward whole levels) and derives it as the mean level index of the normalized probabilities, like Jev's expected value; probabilities normalized to sum 1.
3. `noul` is stretched in logit space by `NOUL_STRETCH` 2.5 (`stretch`).

Scope: only the effort rubric and the mechanical question were measured. The stretch also applies to every other `noul` (jevfort's take/done/single-action questions), unmeasured. Not calibrated: `choice` (probabilities only normalized to sum 1) and the 4-level difficulty rubric. Measurements are noisy: treat small differences as noise.
