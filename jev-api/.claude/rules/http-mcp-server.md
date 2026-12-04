---
paths:
  - "src/mcp/**"
  - "src/shared/**"
  - "mcp.template.json"
---

# jev-api MCP server

## Tool

- `serve.ts` `TOOLS` holds exactly one tool, `request` (`mcp__plugin_jev-api_jev__request`, server key `jev`): visible to the model (no `_meta.ui.visibility`, deferred behind ToolSearch like every MCP tool), no `outputSchema`, no `structuredContent` (the answer is a JSON array; `structuredContent` must be an object).
- Success `{ content: [{ type: "text", text: "<JSON array>" }] }`; failure `{ content: [{ type: "text", text: "request: <reason>" }], isError: true }` (the inner `deny` text unchanged).
- Any other tool name, the removed `cancel` included, answers `-32602 unknown tool`.
- The server takes no URL, header or key from the caller.

## Defaults

- Only in code: `DEFAULT_TIMEOUT_S` 20, `MAX_TIMEOUT_S` 30 (kept for the latency model and the consumer contract), `DEFAULT_OVERFLOW` `haiku`. `answerRequest` applies them in two lines, after validation; only the call's `timeout` / `overflow` overrides them. A `timeout` counts only as a finite number > 0 (anything else falls back silently), above 30 it counts as 30; an invalid `overflow` is an input error.

## Cancellation and the deadline

- `Deps.fetch` is a `SignalFetch` (`(url, init, signal)`); `serve.ts` `realFetch` passes the signal to `fetch` and to the body read (`readBody`), so a deadline or a cancel closes the connection mid-body too.
- `jev.ts` `deadlineFetch(fetch, timeoutMs, signal)` builds `AbortSignal.any([AbortSignal.timeout(timeoutMs), signal])` once per request and adapts it to the signal-less `DoFetch` that `sendRequest` takes (`src/shared/http.ts` is unchanged). It names the end: the call's signal first (`the call was abandoned`), then the deadline (`timeout after <ms>ms`), else a network cause code matching `/^[A-Z0-9_]{1,64}$/` is appended as `<message> (<code>)` (the code names neither host nor port).
- Each in-flight `tools/call` keeps a `Flight { controller, silent }`; `notifications/cancelled { requestId }` aborts it (fetch closed, Haiku child SIGKILLed) and suppresses its answer. A cancel for an unknown or finished id is ignored.

## Config

- The server reads `TYPESAFE_API_KEY`, `TYPESAFE_BASE_URL`, `JEV_URL`, `TYPESAFE_DEFAULT_MODEL` from its own environment once at start (`readConfig`); a running process's environment does not change, so a change needs a restart of Claude Code.
- It never exits for a missing configuration: Claude Code caches a failed start for 15 minutes across sessions. With none of the three access variables set, Haiku answers.
- The learned density lives in `${CLAUDE_PLUGIN_DATA}/density.json` (`densityFileOf`; Claude Code exports `CLAUDE_PLUGIN_DATA` to stdio MCP servers).

## Runtime

- Node and `claude` must both be on the PATH of Claude Code's environment: there is no fallback.
- The server splits its stdin at `\n` only, never with `readline`: `readline` also ends a line at U+2028 and U+2029, which `JSON.stringify` leaves raw (a state holding one arrived as two broken halves and was never answered).
- Proxy: Node's `fetch` ignores `HTTP_PROXY`, so `.mcp.json` sets `NODE_USE_ENV_PROXY` to `${NODE_USE_ENV_PROXY:-1}` (Node 24.5 or later; `NODE_USE_ENV_PROXY=0` turns it off). `fetch` refuses port 9 itself (do not use it in tests).
- No bun launcher: bun starts slower, the other gains are noise against a real request, a `.sh` is not allowed in `plugin/`, and the proxy difference is covered by the variable.

## Endpoint, redaction (`src/shared/*.ts`)

- Endpoint (only with a variable set): `JEV_URL` > `${TYPESAFE_BASE_URL}/v1/systemone` > `https://api.typesafe.ai/v1/systemone`; an invalid set value is an error, never a fallback. Model `TYPESAFE_DEFAULT_MODEL` or `jev-latest`.
- Fetch errors may quote the URL (a DNS failure only the bare host), a runtime quotes a rejected header value whole, and a server may echo the request into an error body. So `sendRequest` redacts every error text it passes on (fetch errors and the HTTP error reason: its strings, object keys and numbers); a successful answer passes unchanged.
  - Numbers are matched on their source text (`JSON.parse` rounds a 20-digit key), and only when the key is made of number characters: a reviver over every number of a megabyte body took seconds.
  - The URL becomes the variable's name, the host `<host>`, a key of 6 or more characters `<TYPESAFE_API_KEY>`.
- The bearer key is sent only to an https endpoint; over http the same request goes out without `Authorization`.
- The live server answers every error, a missing field and malformed JSON included, as `{ error: { code, message, type } }`, e.g. an unknown model as 400 `model 'x' not found`. The public docs say a top-level `detail` instead: a string for 400, an array for 422. `detail` reads both; a reason that is not a string is passed on as JSON text.

## System One questions and answers (`input.ts`, `tools.ts`, `util.ts`)

- The request's `questions` is an object keyed by ids the caller picks, and the answers come back under the same ids: `q0`, `q1`, ... by index (`questionId`).
- The limits follow the live server (model `d1-3b`), not the public docs: `choice` 1 to 255 options (256: HTTP 400), `score` 2 to 10 levels (1 or 11: HTTP 400; the docs say `minItems` 1).
- The validators are stricter than that server, which also takes blank `instructions` and `state` and null `choice` descriptions: they want non-blank text and string descriptions. A `noul` `criteria` of `{}` passes both.
- A `score` answer is a fractional expected level, with `legend` and `probabilities` keyed by the level index as a string; `choice` `probabilities` are keyed by option name. `ask` checks a Jev answer with `hasAnswerShape` (not the `legend`) and passes it on unchanged.
- An invalid call is answered before any I/O; an already abandoned call sends nothing.
