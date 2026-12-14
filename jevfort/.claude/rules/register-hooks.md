---
paths:
  - "src/mod/register.ts"
  - "src/mod/jev/**"
  - "src/mod/steps/**"
  - "src/mod/state/**"
  - "src/mod/engine/**"
  - "src/mod/register.test.ts"
  - "src/mod/phase3.test.ts"
  - "test/support/**"
  - "hooks.template.json"
---

# `register.ts`: hooks, `$` use and engine pitfalls

`src/mod/register.ts` holds every hook and every `$` use. It builds an `Io` (`engine/io.ts`: `$` calls as closures, one per hook call, `ioOf($)`) and the other `src/mod/**` modules take that `Io`, so they never see `$`: `jev/` (`ask.ts` askJev, `readiness.ts` jevMissing/jevApply, `pause.ts`, `result.ts`), `steps/` (the `turn.step` body over `StepEnv`, `check.ts` for `tool.check`), `candidates/` (candidate build, project commands, offerable skills), `agents/` (agent-type routing), `context/` (transcript reads, summary). Module-level state sits in `state/` (`turn.ts` per-turn reads, `ui.ts` band, `session.ts` the conversation state one `register` call owns, `config.ts` the options). `$.env.get` takes a literal name, so `Io` has `jevEnv()` and `tmpEnv()` instead of a generic `env(name)`.

## Engine pitfalls (change how the code must be written)

- The general rules (no `any`/`import()`, `$` only in `register.ts`, no bare `$.<noun>`, one matcher-less hook per
  event): root `.claude/rules/claude-code-hook-facts.md`. Only `register.ts` takes `$`; every other module takes the `Io`
  (`askJev(io, …)`, `debugEffort(io, …)`, `buildCandidates(io, …)`).
- Hooks per event:
  `tool.call` has one unmatched hook (outcome of Jev's own calls, skill
  blocklist) plus one with the matcher `{ tool: "Agent" }`; `turn.step`, `tool.check`, `turn.complete`,
  `session.start`, `session.end` and `agent.offer` have one each (no `session.compact`: jevfort registers none, see below); `tool.offer` and `tool.call` have one matcher hook each for the `auto` tool (the toolbar button).
- `askJev` raises one
  `$.tool.call({ tool: "mcp__plugin_jev-api_jev__request", state, questions, timeout: apiTimeoutS })` (`state` is `JSON.stringify` text, `questions` the
  `Question` objects in id order, `timeout` in seconds equal to the budget, 14 s just under 15 s on the Haiku path), raced against the budget (`TIMEOUT_MS` 4 s, `HAIKU_TIMEOUT_MS` 15 s without Jev access); a `{ deny }`, `isError` (the result is read by `resultText`: `text`, a string `result`, then the text parts of an array `result`; error texts keep jev-api's `request: ` prefix), a rejection, a result that is not
  a JSON array with one answer per question that has the asked type and the fields jevfort reads (`isAnswer`), or the timeout fails the whole `askJev` (`{ ok: false }`,
  never a throw). The engine
  member is typed `tool.call(input): Promise<ToolResult>`.
- Readiness guard: every hook except `session.start`, `session.end` and
  the `ui.render` hook starts with `if ((await jevMissing($)).length) return next(e);` (`return yield* next(e)` in
  `turn.step`, whose `turnRunning` work comes before it; `turn.complete` clears `turnRunning` before
  it). `jevMissing`, `jevApply` and their state `jevTools`/`jevState` are
  module level (`$` may only be passed to top-level functions). `jevTools` is one `$.tool.list()` per turn, shared by
  concurrent hooks: a main-loop `turn.complete` (no `agentId`, or a subagent's while no main-loop turn runs) drops it after its own guard listing (no engine event reports a changed tool
  list), `session.start` drops it right after `next(e)` and lists the session's baseline (a jevfort hook raised inside
  `next(e)` may have cached a listing from before jev-api registered). A rejected or malformed listing counts as the
  tool missing. `jevApply` applies a listing whose missing set differs from `jevState` once (it stores the set; the widgets follow at the next `syncWidgets`). `jevState` is unset from the start of `session.start` until its baseline, so a
  listing raised beneath `next(e)` applies nothing. A new hook needs the guard too; `session.start` must not start with
  it (beneath it, jev-api has not registered request yet). `syncWidgets` reads `jevState` instead (no `jevMissing` call).
- A listing that lacks jev-api's request tool lives at most `JEV_MISSING_TTL_MS` (5000 ms on jevfort's clock, `$.clock.now`): the next `jevMissing` after that lists again (jev-api's MCP server connects after `session.start`, so the baseline listing can miss the tool and would otherwise cost the first turn its step 0). A listing that has the tool keeps its one-turn life; `jevMissingAt` is reset by `dropTurnReads`.
- `tool.check` allows jevfort's own `$.tool.call` of the request tool (`next.origin.plugin === "jevfort"`) over a bare `ask`: jev-api's tool is an MCP tool (jev-api >= 0.8.0) and goes through Claude Code's permission check. A `deny`, an `allow` or a rule's `ask` is never loosened, and a call of any other origin (a model call included) keeps Claude Code's verdict.
- Turn reads: `jevTools` shares its life with `toolListing` (the whole listing; step 0 offers its deferred tools from
  it), `skillList` (step 0's offerable skills) and `haikuPath` (whether jev-api has no Jev env var set and answers
  through Haiku, read through `$.env.get`; a settings `env` change counts from the next turn). `dropTurnReads` drops
  them at every main-loop `turn.complete` and at the next main-loop
  step when a background subagent read them between turns (`readBetweenTurns`, not set by the `session.start`
  baseline); a subagent completion mid-turn keeps them. So jev-api appearing or going away takes effect from the next
  turn.
- Effort band: two widgets in widget-space's toolbar (`band/widgets.ts`, `band/sync.ts`), sent with `$.tool.call({ tool: "mcp__widget-space__set_widget", ... })` through `io.widget`. The effort row (id `effort`, `statustext`) has a part per level from `minEffort` to `maxEffort` (plus the session or chosen effort when outside that range): session effort `bold`, chosen `color: "blue"`, the rest `dim`, from the closure state `band` (written at main-loop step 0 in `turn.step`: `configured` = step-0 `e.effort`, `chosen` = the estimate of any source or the held Haiku/Fable effort; `stepRouted` also writes it at k > 0). The checkbox (id `auto`, `checkbox`, label `Jevfort`, `checked` = not `autoOff`; widget-space draws `✔️ Jevfort` / `✖️ Jevfort`) has `onChanged` = the hidden tool `mcp__jevfort__auto`: a press makes widget-space call it with `{ checked: <new state> }`. `autoOff` is reset at `session.start`, `session.end` and by a reload, never stored.
  - `syncWidgets(io, cfg, ses)` (serialized through `ui.chain`) sends a widget only when its JSON differs from `ui.sent`. It does nothing with `routing: false`, nor before jev-api is ready (`jevState === ""`) unless the effort row was sent before (then it is sent with no parts, which draws nothing; the checkbox stays). It registers the `auto` tool first (`ses.isToolReady`, `io.registerAuto()`; kept across `session.start`, since a tool registration outlives it). Any failure (the tool or widget-space is not there yet, a deny) is one debug line `sending the toolbar widgets failed, retrying at the next sync: <reason>` until the next success; the next sync tries again.
  - Every call is awaited inside a hook (a `$.tool.call` from an unawaited chain skips the plugin's hooks): `syncWidgets` runs at the end of `session.start` (after the baseline), in `session.end` (after `forgetConversation`), in `turn.complete`, before every `next` of `runTurnStep` (so the estimate of step 0 is on screen before the model runs) and in the `auto` tool. `resetUi()` at `session.start` forgets what was sent.
  - The `auto` tool is hidden from the model (`tool.offer` answers `{ isOffered: false }`) and served at `tool.call`: `checked` (boolean, from the checkbox; wins) or `mode` `on`/`off` sets `autoOff`, syncs, answers `{ result: "jevfort: on|off" }`; another mode is `{ deny: "auto: mode must be on or off" }`. Subagent turns do not update the band; `autoOff` also stops Jev taking steps and the bypass (no candidates, no `next_action` question; a press during Jev's answer drops its pick). While `autoOff`,
    the step-0 effort block (first-turn record, estimate, hold) is skipped; the flag is read again after Jev's answer, so a press during the wait keeps the session effort and the band's choice.
- No `session.compact` hook: jevfort registers none (removed in 0.16.0). The built-in `cc-plugin-sec-default` passes `session.compact` on past every user-tier hook, so a Jev keep/drop ranking or a Haiku summary there never ran. jevfort compacts nothing since 0.17.0 and no longer draws the prompt cache countdown (both moved to or replaced by the smart-compact plugin).
- A `tool.call` result has no `exitCode` (failures: root `claude-code-hook-facts.md`).
- `turn.step` `usage` may be `null`; `command.run` returning `{}` prints no row and records no model context.
- `cc-plugin-sec-default` skips every user-tier `prompt.compose`/`prompt.section`/`prompt.context` hook, so the mod
  registers none of them (and no `prompt.submit` hook: jevfort does not classify prompts). It also passes
  `classic.Stop` on past every user-tier hook (notice `its classic.Stop hook was skipped`); jevfort has no Stop-time work.

## Storage calls must run in-frame

Why and what breaks otherwise: root `claude-code-hook-facts.md`. jevfort uses `$.store`, `$.tool.call` (jev-api's
request tool) and `$.fs`; every `askJev` is awaited in-frame.

## Tests: the jev-api fake

`test/support/setup.ts` `setup` stubs `tool.list` (jev-api's request tool) and `tool.call`: a request call answers jev-api 0.8's MCP shapes (`{ result: [{ type: "text", text }], text }`; an `{ __error }` answer or an HTTP status `{ isError: true, result: [...], text: "request: <reason>" }`; an `{ __deny }` answer `{ deny }`), an unlisted tool makes the call throw, any other tool answers `{ result: "tool output" }`. The engine takes one stub per event, so a test that needs its own answer for an event `setup` stubs hooks ahead of it with `over(event, fn)` (`below(fn)` for a tool call that is not the request tool's; `next(e)` runs the stub), and a `tool.check` stub beneath the mod is `beneathCheck(answer)` (the engine checks the mod's own request call too; `bareAsk` answers a bare `ask` for every call, so the own-call allow is exercised). The own-origin `tool.check` rows are unit tests in `src/mod/own-call-check.test.ts`: the vitest kit dispatches no `tool.check` for a mod's `$.tool.call` and gives test-fired events origin `engine`. It records each request question on its own (with its `type`), so assertions read per
question. Request questions carry no id: the fake finds it by the `instructions` text (`questionId` in the kit).
