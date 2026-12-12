# github-issue-system

Mod-only plugin (`src/mod/register.ts`) plus the user-only skill `github-issue-system:issues`. Depends on `taskflow` (the background sessions run `/taskflow:build-task --headless`) and `jev-api` (ratings). All rigid logic is `$`-free TypeScript under `src/mod/**` over the `Io` closures of `io.ts`; the skill only calls the `issues` tool.

## Modules (`src/mod/`)

Every module exports at most six names and no `oxlint-disable` is used.

- `register.ts`: the only `$` module. Hooks `session.start` (reset, interactive flag, tool registration), `session.end` (timer cancel, pane close), `turn.start` (registration retry), `tool.check` on `JEV_TOOL` (`ownJevCheck`), `tool.call` on `mcp__github-issue-system__issues` (`on`/`off`/`status`), `ui.render` (`Pane`, `PANE_ID`). `engineIo` wraps `$.process.run` (`{ code, stdout, stderr }`, a rejected start is `code -1`), `$.process.spawn` (reviewer, prompt on stdin, 1 MiB stdout, `REVIEW_TIMEOUT_MS`), `$.session.send`, the jev call (`JEV_WAIT_MS` race, `JEV_PAUSE_MS` pause after a timeout), `$.clock.now`, debug log and pane redraw.
- `tick.ts` `runTick`: session list (`claude agents --json`, unknown → `null`), pending cleanups, issues, claimed tickets, dispatch, sweep, priorities, draw. `claimed.ts` `handleClaimed`: step 4 for one claimed ticket. `merge.ts`: `mergeTicket`, `cleanupSession`, `retryCleanups`, `closeIssue`.
- `github/`: `queries.ts` (GraphQL), `gh.ts` (`gh`, `ghJson`, `graphqlArgv`, `postComment`), `json.ts`, `markers.ts`, `checks.ts` (port of issue-loop `checks.mjs`; `checkSummary` ignores `github-issue-system/review`), `issues.ts`, `pr.ts` (`readPr`: the merge gate; review markers only from the viewer's `reviews` bodies).
- `session/`: `dispatch.ts` (names, branch, prompt, argv), `agents.ts`, `signal.ts`, `launch.ts` (`dispatchIssue`).
- `review/`: `request.ts`, `verdict.ts`, `runner.ts`, `flow.ts` (`startReview`: status first, marker review second).
- `jev/` (copies of decide's helpers, origin plugin `github-issue-system`), `rating/` (`severity.ts`, `priority.ts`; rule fallbacks: finding blocking, priority `high` for bug / `normal` for enhancement).
- `pane.ts`, `phase.ts`, `control.ts`, `text.ts`, `limits.ts` (`LIMITS`), `tracked.ts` (`capSet`/`capMap`, `MAX_TRACKED` 512), `io.ts`.

## Tests

One test set under vitest (`pnpm --filter github-issue-system test`): unit tests beside each module; `tick.test.ts`, `merge.test.ts`, `review/flow.test.ts`, `session/launch.test.ts` over `test/support/fake-io.ts` (scripted world, injected clock); `src/mod/register.test.ts` on `claude-code/testing` (`portable: "error"`, excluded in the root `vitest.config.mts`); `test/assets.test.ts` pins the skill. Not driven in the kit: the pane drawing and `process.spawn` (the review flow is covered over the fake `Io`); `ownJevCheck` is driven by hand in `jev/request.test.ts`.

## Live checks

Run once on a scratch GitHub repository with `--plugin-dir github-issue-system/plugin --plugin-dir jev-api/plugin`; record the result here and fix the code where a check contradicts the design.

| Check | What                                                                                                                                                                                                                                                                       | Result      |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| L1    | `claude --worktree gis-1-<epoch> --bg "<prompt>"` prints the session id `parseSessionId` reads; `claude agents --json` lists it with a `SessionState` status word                                                                                                          | not run yet |
| L2    | `$.session.send({ to: { sessionId } })` to an idle `--bg` session is delivered and starts a turn                                                                                                                                                                           | not run yet |
| L3    | `copilot --silent` (if installed; `-p -` takes "-" as the prompt, checked) and `claude -p --output-format text` read the prompt from stdin and print the JSON verdict                                                                                                                                          | not run yet |
| L4    | a pane row link opens the issue URL from the terminal (OSC 8 / ctrl-click)                                                                                                                                                                                                 | not run yet |
| L5    | end to end on one issue: dispatch, PR, seeded blocking finding (failure status, marker in the viewer's COMMENTED review body), signal, fix push, re-review, success and approved marker on the new head, merge, `claude rm` in the merge tick, issue closed, pane `merged` | not run yet |
| L6    | jev ratings logged for a finding and a priority; with `JEV_URL=http://127.0.0.1:9` the debug log says "jev-api gave no usable answer", the finding blocks and the pane shows the rule priority with `*`                                                                    | not run yet |

## Before commit

`pnpm lint && pnpm --filter github-issue-system build && pnpm --filter github-issue-system test`, then `claude plugin validate github-issue-system/plugin`.
