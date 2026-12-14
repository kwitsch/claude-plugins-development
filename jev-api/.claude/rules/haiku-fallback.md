---
paths:
  - "src/mcp/haiku.ts"
  - "src/mcp/claude-path.ts"
  - "src/mcp/vendor.ts"
  - "src/mcp/generate.test.ts"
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
- The provider runs with no tools, `strictMcpConfig: true` (no user or managed MCP servers), the calibration text as `systemPrompt` (not mixed into the user turn), no filesystem setting sources, no persisted session and a private temporary working directory. Its subprocess environment removes `CLAUDECODE` and sets `JEV_API_HAIKU_CHILD=1`. The provider does not hand the child the server's whole environment, only an allowlist (`HOME`, `PATH`, `LANG`, `TERM`, `TMPDIR`, proxy and CA variables, `CLAUDE_CONFIG_DIR` and every name starting `ANTHROPIC_`, `CLAUDE_`, `AWS_` or `GOOGLE_`): `TYPESAFE_API_KEY` and `JEV_URL` never reach it, an `ALL_PROXY` or `AZURE_*` does not either.
- The shipped plugin has no `node_modules`, so the Agent SDK cannot find its own native binary: `findClaude` (`claude-path.ts`) passes `pathToClaudeCodeExecutable` from `CLAUDE_CODE_EXECPATH`, else `claude` on `PATH`; if neither is found and the generation fails with a "not found" or `ENOENT` error, the reason is `fallback: claude CLI not found on PATH or CLAUDE_CODE_EXECPATH (<SDK error>)`. Only the built server shows this (unit tests run with `node_modules`): smoke-test `plugin/mcp/server.mjs` over stdio after a change.
- The prompt is passed as a normal AI SDK prompt; no handwritten CLI argument construction or JSON-envelope parsing remains.
- `AbortSignal.any([AbortSignal.timeout(timeoutMs), callSignal])` (built once, in `askHaiku`) stops a timed-out or abandoned generation. The `spawnClaudeCodeProcess` hook passes the SDK's forwarded `signal` to `spawn`, so Node kills the child once the SDK's graceful close has run (`askHaiku` races the generator against the signal, so the answer still comes at the deadline while the close runs behind it), and keeps a handle to each child: `stopHaiku` (process exit) SIGKILLs live children. The SDK reads stderr only for a child it spawns itself, so the hook drains the child's stderr (`resume()`): an unread pipe blocks the child at 64 KiB. The private directory is removed in `finally` and on process exit; a failing removal leaves a `[jev-api]` debug line on stderr and is retried at shutdown.
- Authentication uses the existing Claude Code session through the Agent SDK provider.
- `vendor.ts` (the bundle entry) exports `z`, `McpServer` and `serveStdio` statically and `ai`, `ai-sdk-provider-claude-code` and `@ai-sdk/typesafe-ai` as dynamic-`import()` loaders: a server start evaluates only zod and the MCP SDK, a call loads what it uses (about 140 ms and 48 MB RSS for all three).
- The provider's `logger` is off and `AI_SDK_LOG_WARNINGS` is `false`: the pinned model id is not in the provider's list and would log the same warnings on every call.

## The official AI SDK harness (`@ai-sdk/harness-claude-code`): not adopted yet

- Read from the docs (harness-agent, claude-code) and the published packages, 2026-12-12; not run (the spike was refused by the permission classifier). The adapter is a `HarnessAgent` with `agent.generate({ session, prompt, abortSignal })` (per-call `abortSignal` exists), `output: Output.object({ schema })`, `model: "claude-haiku-5-5"`, `activeTools`, `permissionMode`, `strictMcpConfig`.
- Its runtime location is a "sandbox bridge": Claude Code runs inside a network sandbox with an exposed port, reached over a WebSocket. The official sandbox for it is `@ai-sdk/sandbox-vercel` (Vercel account, `VERCEL_OIDC_TOKEN`); `@ai-sdk/sandbox-just-bash` serves only host-process harnesses. Local sandbox providers exist only as community packages (`ai-sdk-sandbox-local`, `ai-sdk-sandbox-runtime`, `ai-sdk-sandbox-docker`, ...), all experimental.
- The bridge's bootstrap recipe runs `npm install --frozen-lockfile` of the Agent SDK inside the sandbox before the first turn (`dist/bridge/package.json` and lockfile of the adapter): a runtime install on the user's machine, against the plugin's zero-`node_modules` shipping and the 20 s call timeout.
- Spike 2026-12-12 (`@ai-sdk/harness-claude-code` 1.0.213, `ai-sdk-sandbox-local` 0.1.2, Node 26): the community local sandbox lacks `getPortEndpoint` (needed explicit `port` and `portEndpoint` settings) and request transformations (credentials fall back to forwarding); `createSession` spent 16 s in the bridge bootstrap before the first failure, and with both settings the bridge never completed the WebSocket handshake in 120 s, so no call ever reached Haiku. A swap is not viable now: revisit when an official local sandbox exists or the community one tracks the harness API; then measure cold and warm calls, tool-free and MCP-free runs, abort and the Claude Code login.
- Spike 2026-12-12 with `@ai-sdk/sandbox-just-bash` 1.0.209 (`@ai-sdk/harness` 1.0.208, `createJustBashNetworkSandboxSession`): `createSession` fails after 45 ms in the bootstrap (`pnpm install --frozen-lockfile`, exit 127). The sandbox is an in-process virtual bash: `node`, `npm`, `pnpm` and `claude` are all "command not found", so neither the bridge nor the CLI can run in it. It serves host-process harnesses only, as the docs say; it is no option for the Claude Code harness.

## The official Anthropic decision adapter (`anthropic.decisionModel`): not adopted

- Read from the `ai` 7.1.5 docs (`decisions.mdx`), 2026-12-12. `@ai-sdk/anthropic` adapts structured output for `experimental_decide`, but its `choice` and `score` answers carry no probability distribution and its `boolean` is a prompted P(true); `confidence`, `probabilities` and the calibration below (all three parts) are what jevfort and taskflow read. It also needs an Anthropic API key and does not use the Claude Code login. `ai-sdk-provider-claude-code` 4.6.1 has no `decisionModel`. Keep `generateText` with `Output.object` over the community provider; revisit when the adapter returns probabilities and an official provider can use the Claude Code login.

## Reading the reply

In this order:

1. An abandoned call → `request: the call was abandoned`, no `fallback:` prefix (user decision: abandon is outside the Haiku error rule).
2. A deadline → `fallback: timeout after <ms>ms`.
3. Any other AI SDK/provider error → `fallback: <error message>`, cut after 1000 characters (`REASON_MAX_CHARS`).
4. `checkAnswer` validates each structured answer; a missing or invalid answer → `fallback: Haiku's reply had no valid <type> answer for questions[<i>]`. Never a made-up answer.

## The schema (`haikuSchema`)

- `{ answers: { q0, q1, ... } }`, all required, no extra properties. noul: `type` const and `noul` 0..1. choice: `type` const, `choice` enum of the option names, `confidence` 0..1, `probabilities` with every option required (0..1). score: `type` const, `score` 0..levels-1, `confidence` 0..1, `probabilities` `"0"`..`"<levels-1>"` required (0..1).
- The structured schema requires every question and rejects additional properties; above 100000 bytes of JSON schema (`SCHEMA_MAX_BYTES`; the Agent SDK passes it as one `--json-schema` argument and Linux caps one argument at 128 KiB) a generic `{ answers: record }` schema is used and `checkAnswer` validates every answer.

## Calibration toward Jev (keep all three)

1. `HAIKU_SYSTEM` ends with a calibration paragraph: use the full noul range, spread probabilities, lowest level that fully handles the case, no whole-number scores.
2. `checkAnswer` ignores Haiku's own `score` (it rounds toward whole levels) and derives it as the mean level index of the normalized probabilities, like Jev's expected value; probabilities normalized to sum 1.
3. `noul` is stretched in logit space by `NOUL_STRETCH` 2.5 (`stretch`).

Scope: only the effort rubric and the mechanical question were measured. The stretch also applies to every other `noul` (jevfort's take/done/single-action questions), unmeasured. Not calibrated: `choice` (probabilities only normalized to sum 1) and the 4-level difficulty rubric. Measurements are noisy: treat small differences as noise.
