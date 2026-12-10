# decide

Mod-only plugin (`src/hooks/register.ts`), plus the skill `decide:headless` and the agent `decide:decider`. At every main-loop turn end the mod judges the final answer with jev-api and acts on the verdict: a notification, the user's answer to an open question (AskUserQuestion dialog), decisions made for the user (headless on), or a prompt to continue (headless on). All logic is code; the only prose is a handful of constants (the three prompt templates, the extraction and advisor prompts, `ASK_DENY`, `HEADLESS_ON_LINE`, the notices) and the decider agent's definition.

## Deviations from the original request (decided, keep)

- **No MCP server, no question skill.** The owner first asked for an MCP server serving a mode-specific question skill. MCP-served skills cannot load where decide must work: the docs ([Use skills from MCP servers](https://code.claude.com/docs/en/mcp.md#use-skills-from-mcp-servers), [Requirements for skills from MCP servers](https://code.claude.com/docs/en/mcp.md#requirements-for-skills-from-mcp-servers)) limit them to interactive sessions (never `claude -p`, the Agent SDK, cloud sessions or GitHub Actions), signed in with `/login` on Pro, Max or Ultra (Team and Enterprise only with the managed setting `disableDirectMcpSkills: false`), no custom `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN` or `apiKeyHelper`, feature-flag fetching on, model Fable, Opus 4.8, Sonnet 5, Haiku 5.5 or later. Observed with 2.1.341: neither `claude -p` nor the owner's interactive session ever sent `skills/list`. Owner mandate of 2026-12-10: work on the installed client, logic in mod code. The server, the three `resolve-questions*` skills, the `Skill` rewrite, the completion marker `decide: task complete`, `VERIFY_HEADLESS` and the `DECISION_SIGNALS` phrase list are gone.
- **jev-api is a hard dependency** (`claudePlugin.dependencies: ["jev-api"]` in `package.json`, as taskflow declares it). Claude Code does not load decide at all without jev-api (debug log `dependency-unsatisfied`).
- **"The advisor" is not callable from a mod**: the advisor tool is server-side (`$.tool.call({ tool: "advisor" })` throws). Tier 1 is `$.model.complete` with the model named by the `advisorModel` setting (read from `$.settings.read()`), which sees only what decide passes; tier 2 is the `decide:decider` agent (`$.agent.spawn`), which can read the repository.

## Modules (`src/hooks/`)

- `register.ts`: every `$` call (the engine rejects `$` in functions of another module), the hooks, and `engineIo`, which wraps the `$` helpers in closures as the `Io` the step functions take. Keep it under the 500-line lint limit: logic goes to the modules below.
- `verdict.ts` (pure): the judge request (`verdictRequest`: task <= 1500 code points, answer clipped by `clipAnswer` (each paragraph <= 800 code points, 60 % head + 30 % tail; whole <= 6000), `timeout: 8`, `overflow: "error"`, two `choice` questions: the state over `done | stopped_early | open_decision | blocked | info` and the paragraph `none | p1..pN` (<= 40 paragraphs without fenced code, each option <= 300 code points)), `checkRequest` (one `noul` on the located paragraph), `parseAnswers` (strict: array of the asked length and types, a `choice` among its probabilities, every probability in [0, 1]), `readVerdict` (open when the state is `open_decision` or the check >= `NOUL_OPEN` 0.5; regex fallback `fallbackVerdict` when no answer, a state outside the five, or a top probability < `MIN_TOP` 0.45 with no paragraph located), `toolText`/`readJev`, `ownJevCheck`.
- `flow.ts` (pure): `nextAction(turn end, verdict, memory)` -> `none | notify | ask | decide | submit`.
- `questions.ts` (pure): `deterministicQuestion` (the located paragraph's prose is the question; options are its list items, else the list right after it, else an inline "either X or Y"; bold `**A**` or `A)` labels lead an option, else the first five words), `extractionPrompt`/`parseExtraction` (Haiku fallback, strict JSON, 1-4 questions with 2-4 distinct options), `askInput`, `readAnswers`, `mdPaths`, the answer/decision prompt templates and `CONTINUE_PROMPT`.
- `decisions.ts` (pure): tier 0 `choiceRequest`/`jevDecisions` (accept only an offered option at top >= `DECIDE_TOP` 0.8 and margin >= `DECIDE_MARGIN` 0.5), tier 1 `advisorPrompt`/`advisorDecisions` (asked id and offered option key only), tier 2 `deciderPrompt`/`deciderDecisions` (option text or free text).
- `turn-flow.ts`: the steps over `Io` (`judge`, `questionsFor`, `askUser`, `decideOpen`, `deciderAnswered`), unit-tested with a fake `Io`.
- `turn-end.ts`: notices, `ASK_DENY`, `HEADLESS_ON_LINE`, `findQuestions` (the regex fallback), `cut`, `notice`, `pushDelivered`. `inputs.ts`: the headless tool input, the pane file loader. `tool-specs.ts`: the headless tool and its registration with back-off.

## Turn end (`turn.complete`, `agentId` undefined)

1. Judge: `judge` with the stored task. jev is called with `$.tool.call({ tool: "mcp__plugin_jev-api_jev__request", ... })`, raced against `JEV_WAIT_MS` (10 s); a timeout pauses jev for `JEV_PAUSE_MS` (60 s, fallback meanwhile). `tool.check` turns a bare ask on decide's own jev call into allow (`ownJevCheck`, as jevfort does).
2. `nextAction`: `aborted` -> nothing; `error`/`refusal` -> `Turn ended: <reason>.`; `open_decision` -> ask (off) / decide (on); `stopped_early`/`blocked` -> `STOPPED_NOTICE` (off) / `CONTINUE_PROMPT` (on); `done`/`info` -> `TURN_DONE_NOTICE` (off) / `TASK_DONE_NOTICE`, or `UNCONFIRMED_NOTICE` when the verdict came from the fallback (on). The turn that switched headless on (`switchedOn`) ends with nothing unless something is open.
3. Ask (off): questions (`questionsFor`), the first `.md` path that loads (stat: regular file, not a link, <= 1 MiB; bounded read) in the pane `decide-file`, `$.agent.call({ tool: "AskUserQuestion", input })` (waits as long as the user needs; time inside a `$` call does not count against the 40 s hook budget), pane closed in `finally`, the answers through `answersPrompt`. No questions, a deny, a rejection (Esc) or no answer -> `OPEN_QUESTION_NOTICE`.
4. Decide (on): tier 0 jev, tier 1 advisor model, tier 2 `decide:decider` via `$.agent.spawn` (always background; the mod records the id and returns). The agent's own `turn.complete` (`agentId` = that id) hands its decisions back (`decisionsPrompt`); its hand-back prompt to the main conversation (`<agent-message from="<id>">`, origin `peer`/`isMeta`) is dropped in `prompt.submit`. No answer within `DECIDER_WAIT_MS` (15 min) -> `CONTINUE_PROMPT`. No questions found or nothing decided -> `CONTINUE_PROMPT`.
5. Own prompts go through `submitOwn`: `$.prompt.submit` not awaited (it resolves at idle), `pendingOwn`, `followUps`, `handled` (the identity: the open paragraph's prose, or the whole prose of an early stop).
6. Guards (`flow.ts`): repeat guard (identity in `handled`, every identity since the last turn decide did not start) and runaway guard (`followUps >= MAX_FOLLOW_UPS` 50); at a stop one notification (`HEADLESS_STUCK_NOTICE` on, `OPEN_QUESTION_NOTICE` off), the flag unchanged. `turn.start` of a main turn decide did not start resets `followUps`, `handled`, `switchedOn`; `session.start`/`session.end` reset all memory.

## State and task

- `$.state` keys (declared in `assets/types/decide.d.ts` and in `register.ts`): `headless` (boolean) and `task` (string, <= 20,000 code points), both `{ lasts: "transcript" }`.
- `task` is written in `prompt.submit` for origin `composer` (interactive) and `sdk` (`claude -p`), not for `plugin` (decide's own prompts), `peer` or `isMeta` (agent hand-backs), and not for a bare `/decide:headless [on|off|status]`. Owner rule "the first real user prompt; each user-typed prompt replaces it": every prompt the user types replaces it.
- Effective mode: `claude -p` (`session.start` `isInteractive === false`) is always headless; else the stored flag; an unreadable flag counts as off. While on, `AskUserQuestion` from the model is denied with `ASK_DENY` (decide's own `$.agent.call` is not, origin `decide`).
- Notifications: `PushNotification` through `$.tool.call`, falling back to `$.ui.notify` when `pushDelivered` says unsent; at most `PUSH_MAX` 200 UTF-16 units (`notice`).

## Decisions made without the owner (evidence)

- `$.settings.read()` and its `advisorModel`, not `$.settings.read({ key })`: the vitest kit resolves no key; the whole read works in both (spike A logged `advisorModel` among the keys).
- Tier 2 finishes in the agent's own `turn.complete` instead of waiting in the main hook: a plain wait counts against the 40 s hook budget and the decider runs on opus at high effort.
- Extraction model `haiku`; deterministic options first, so most option lists never reach a model.
- No questions or no decision in headless on -> `CONTINUE_PROMPT` (the model decides itself) rather than a stop: the run must not hand back to an absent user.

## Tests

- Unit (vitest, beside each module): `verdict.test.ts` (the 14 jev spike cases in `test/fixtures/judge-cases.ts`, rebuilt from the recorded numbers of `judge-v3-jev.log`; thresholds on both sides), `flow.test.ts`, `questions.test.ts`, `decisions.test.ts`, `turn-flow.test.ts` (fake `Io`), `turn-end.test.ts`, `inputs.test.ts`, `own-call-check.test.ts`, `copies-drift.test.ts`; `test/assets.test.ts` pins the agent and the headless skill.
- Mod tests: `claude-tests/register.test.ts` on `claude-code/testing`, run by `pnpm --filter decide test` and by `pnpm --filter decide test:plugin`. The engine under `claude plugin test` raises `$.agent.spawn` in the Agent tool's shape (`subagent_type`) and reads a stub's `result`; the vitest kit reads `subagentType` and `value`: the stub serves both. Copies of the asserted texts live in `claude-tests/copies.ts`, pinned by `copies-drift.test.ts`.
- Revert checks (vitest JSON report, after the flow commit): judge reduced to the regex fallback 15 failed; hand-back drop removed 1; own jev allow removed 1; switch-on turn not quiet 3; fallback reported as finished 3; repeat guard on the last identity only 1; no jev pause 1; tier-0 threshold removed 5.
- Before commit: `pnpm lint && pnpm --filter decide build && pnpm --filter decide test && pnpm --filter decide test:plugin`, then `claude plugin validate decide/plugin`.

## The incident

A headless `build-task` run ended with "build-task stopped at step 4.2 …", a table, "**Open decision for you:** … Which way to go:", two option bullets and "I did not ask now because the run is headless.", without any `?` (`claude-tests/incident.ts`). The regex test finds nothing in it; jev's verdict is `open_decision` with the paragraph located (spike: 0.68 open, check 0.96), and `deterministicQuestion` reads the two bullets as the options.

## Live checks

See the section below, filled from the runs of this design.
