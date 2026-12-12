---
paths:
  - "src/mcp/**"
  - "src/shared/**"
  - "mcp.template.json"
---

# jev-api MCP server

## Tool

- `serve.ts` `createMcpServer` registers exactly one tool (`SPEC` from `tools.ts`), `request` (`mcp__plugin_jev-api_jev__request`, server key `jev`): visible to the model (no `_meta.ui.visibility`, deferred behind ToolSearch like every MCP tool), no `outputSchema`, no `structuredContent` (the answer is a JSON array; `structuredContent` must be an object).
- Success `{ content: [{ type: "text", text: "<JSON array>" }] }`; failure `{ content: [{ type: "text", text: "request: <reason>" }], isError: true }` (the inner `deny` text unchanged).
- Any other tool name, the removed `cancel` included, is refused by the SDK.
- The server takes no URL, header or key from the caller.

## Defaults

- Only in code: `DEFAULT_TIMEOUT_S` 20, `MAX_TIMEOUT_S` 30 (kept for the latency model and the consumer contract), `DEFAULT_OVERFLOW` `haiku`. `answerRequest` applies them in two lines, after validation; only the call's `timeout` / `overflow` overrides them. A `timeout` counts only as a finite number > 0 (anything else falls back silently), above 30 it counts as 30; an invalid `overflow` is an input error.

## Cancellation and the deadline

- `jev.ts` calls `experimental_decide` from `ai` with `@ai-sdk/typesafe-ai`; it maps the public `noul` type to the SDK's `boolean` type and disables SDK retries. The custom SDK fetch adapts `Deps.fetch` so tests can inject I/O and so `JEV_URL` remains a full endpoint override.
- `Deps.fetch` is a `SignalFetch` (`(url, init, signal)`); `serve.ts` `realFetch` passes the signal to `fetch` and the body read (`readBody`), so a deadline or cancel closes the connection mid-body too. The request signal is `AbortSignal.any([AbortSignal.timeout(timeoutMs), callSignal])`; error handling gives cancellation precedence over the deadline (`the call was abandoned`, then `timeout after <ms>ms`).
- The SDK hands each `tools/call` an abort signal (`ctx.mcpReq.signal`); `notifications/cancelled { requestId }` aborts the provider request and Haiku generation and the SDK sends no answer. A cancel for an unknown or finished id is ignored.

## Config

- The server reads `TYPESAFE_API_KEY`, `TYPESAFE_BASE_URL`, `JEV_URL`, `TYPESAFE_DEFAULT_MODEL` from its own environment once at start (`readConfig`); a running process's environment does not change, so a change needs a restart of Claude Code.
- It never exits for a missing configuration: Claude Code caches a failed start for 15 minutes across sessions. With none of the three access variables set, Haiku answers.
- The learned density lives in `${CLAUDE_PLUGIN_DATA}/density.json` (`densityFileOf`; Claude Code exports `CLAUDE_PLUGIN_DATA` to stdio MCP servers).

## Runtime

- Node and Claude Code must be available in Claude Code's environment: the Claude Code AI SDK provider uses the existing Claude Code authentication for Haiku.
- The server splits its stdin at `\n` only, never with `readline`: `readline` also ends a line at U+2028 and U+2029, which `JSON.stringify` leaves raw (a state holding one arrived as two broken halves and was never answered).
- Proxy: Node's `fetch` ignores `HTTP_PROXY`, so `.mcp.json` sets `NODE_USE_ENV_PROXY` to `${NODE_USE_ENV_PROXY:-1}` (Node 24.5 or later; `NODE_USE_ENV_PROXY=0` turns it off). `fetch` refuses port 9 itself (do not use it in tests).

## Endpoint, redaction (`src/mcp/provider.ts`)

- Endpoint (only with a variable set): `JEV_URL` > `${TYPESAFE_BASE_URL}/v1/systemone` > `https://api.typesafe.ai/v1/systemone`; an invalid set value is an error, never a fallback. Model `TYPESAFE_DEFAULT_MODEL` or `jev-latest`.
- Provider errors may quote the URL (a DNS failure only the bare host), a runtime may quote a rejected header value whole, and a server may echo the request into an error body. `provider.ts` redacts error messages and HTTP reasons (including strings, object keys and numeric secrets); successful answers pass through the SDK mapping.
  - Numbers are matched on their source text (`JSON.parse` rounds a 20-digit key), and only when the key is made of number characters: a reviver over every number of a megabyte body took seconds.
  - The URL becomes the variable's name, the host `<host>`, a key of 6 or more characters `<TYPESAFE_API_KEY>`.
- The bearer key is sent only to an https endpoint; over http the same request goes out without `Authorization`.
- The SDK fetch adapter always posts to the one resolved endpoint (`endpoint()` in `provider.ts`), so `TYPESAFE_AI_BASE_URL` of the environment cannot redirect the request or the key. A 2xx reply the SDK cannot use (not JSON, or JSON of the wrong shape) is `HTTP <status> response was not usable` (never handed to Haiku); only status 400 and above is. A connection failure reports `fetch failed (<code>)`, not the wrapped address.
- The live server answers every error, a missing field and malformed JSON included, as `{ error: { code, message, type } }`, e.g. an unknown model as 400 `model 'x' not found`. The public docs say a top-level `detail` instead: a string for 400, an array for 422. `detail` reads both; a reason that is not a string is passed on as JSON text.

## System One questions and answers (`input.ts`, `tools.ts`, `util.ts`)

- The request's `questions` is an object keyed by ids the caller picks, and the answers come back under the same ids: `q0`, `q1`, ... by index (`questionId`).
- The limits follow the live server (model `d1-3b`), not the public docs: `choice` 1 to 255 options (256: HTTP 400), `score` 2 to 10 levels (1 or 11: HTTP 400; the docs say `minItems` 1).
- The validators are stricter than that server, which also takes blank `instructions` and `state` and null `choice` descriptions: they want non-blank text and string descriptions. A `noul` `criteria` of `{}` passes both.
- A `score` answer is a fractional expected level, with `legend` and `probabilities` keyed by the level index as a string; `choice` `probabilities` are keyed by option name. The SDK hands Jev's `confidence` and `legend` over in `providerMetadata.typesafe`; the server passes them, the `score` and the probabilities through as Jev returned them (shape validated only, no stretch, renormalizing or rebuilding: that is Haiku-only).
- The SDK validates a Jev reply strictly: an answer id the request did not ask for, a `choice` that is not the highest-probability option, or probabilities that do not sum to 1 within the SDK's tolerance fail the call as `request: response had no valid answer for the questions` (no question index; the SDK error does not name one), and token usage is not learned from such a reply. jev-api 0.8.0 accepted these replies.
- An invalid call is answered before any I/O; an already abandoned call sends nothing.
