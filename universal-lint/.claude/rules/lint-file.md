---
paths:
  - "src/hooks/**"
  - "src/mod/**"
  - "src/shared/**"
  - "src/mcp/**"
  - "hooks.template.json"
  - "mcp.template.json"
  - "test/*.test.ts"
  - "scripts/perf.ts"
---

# the lint core under `src/shared/`, the mod and the lint server: what must hold

Constraints of the lint hook, one section per area. Most of what looks odd here is deliberate.

## Hook contract

- One stdio MCP server per session owns every lint run and all cross-event state, in memory; the mod sends `file_edited` and the idle wake, `mcp_tool` hooks call the other events, `watch-paths.ts` alone serves SessionStart and CwdChanged.
- Six tools: `file_edited` and `next_report` are model-visible (`modelVisible`, `_meta` `["model", "app"]`); `stop`, `file_changed`, `prompt_submitted` and `subagent_started` are hook-only (`["app"]`). The tool table is `buildTools` in `src/mcp/tools.ts` (importable and unit-tested); `server.ts` only serves it. No tasks capability; every handler answers an object, never `isError`.
- The server issues one session key per session id to the mod's first call for it (`/clear` gives the same server process a new session id); `file_edited` and `next_report` act only for that key, anything else gets a neutral answer and changes no state. The mod keeps one key per session id and overlapping first calls of a session wait for the one that fetches it (`call` in `src/mod/register.ts`).
- A call its client cancelled (`notifications/cancelled`, abort reason `CANCELLED`) drops its work and keeps every journal record it claimed (`callCancelled`); a call that ended at its own 90 s deadline does not (a hanging file is not linted again for another full deadline at every stop).
- The mod's `prompt.submit` hook (typed and queued prompts, not the mod's own wake) bumps the idle-window generation: a wake loop of an older window stops before its next poll. No rotation.
- `next_report` answers one word (`ready`, `timeout`, `busy`) or a key issue, never finding text. Finding text leaves the server only through the keyed `file_edited` answer (`context`), the `stop` block and the `prompt_submitted` context.
- Every capped state map (`written`, `roots`, `scratchpads`, `keys`, `outbox`, `active` subagents) is written only through `capSet` with `STATE_CAP` (5000, oldest dropped).
- Budget per tool call: `HOOK_TIMEOUT_MS` (90 s) for an awaited lint, `WAKE_WAIT_MS` (25 s) for `next_report`; no blocking wait in the server (`Atomics.wait`, `execFileSync`, `spawnSync`) on any path a tool call reaches. A cancelled call (`notifications/cancelled`) spawns nothing new and kills the running group.
- Findings are the `universal-lint…: …` text (the hook's `context` or the `stop` reason); nothing to report is `{}`. Every guard failure, clean result, skip, crash, missing tool and cancelled call is silent (fail open).
- Read-only: never pass `--fix`, `--format` or `--write` to a tool, never modify the linted file, never write into the project tree (state lives in the server process; the only files are the fallback under `CLAUDE_PLUGIN_DATA` or the OS temp dir: npx stamp, watch-list output; the PATH probe memo is in server memory).
- Linter children run through `spawnGroup` (detached process group, killed as a whole on timeout, on cancel and when the server exits; its promise settles `SETTLE_GRACE_MS` after the SIGKILL even when a pipe holder outside the group keeps `close` from firing). Every inner timeout ends before the 90 s budget: re-derive the budget when a timeout changes.
- A linter's stdout and stderr are both captured and never ignored. Success is decided by each tool's exit-code contract (`classifyExit`), checkstyle by its output; a new tool needs its contract checked against the live tool, not only its docs.
- the lint modules under `src/shared/` start no work at import; each entry is a separate file (`CLAUDE.md`).

## Who gets a finding, and when

- A Write/Edit lints at once in the server. Its findings go to the agent that made the edit: a main-conversation edit gets its findings as `context` of its own tool result when they are ready, else through the outbox (`next_report` `ready`, the idle wake, or the next `prompt_submitted`), and the turn's last edits through the `stop` block.
- A subagent's edit (`agent_id` in the event) is journaled and not linted at once. Its `SubagentStop` lints its files once and blocks the subagent with the findings.
- A FileChanged event names no agent. While a subagent of the session is active (`subagent_started`, from the SubagentStart hook; renewed by the agent's own Write/Edit, which never creates an entry; dropped after `SUBAGENT_STALE_MS`, 1 h, without a sign of life; `src/shared/edits/subagents.ts`) the server journals it under the session's subagent pool (`POOL_AGENT`, owner `poolOwnerOf(session)`, `src/shared/edits/pool.ts`) after the git skips and does not lint it: nothing is held, delivered or woken, so main Stop, `prompt_submitted` and the idle wake never claim it while a subagent runs.
- The SubagentStop of the only known active agent sweeps its own records and the pool together (`sweepHandler(args, true)`, one lint per file) and blocks that agent once; a blocking SubagentStop keeps the agent active, every other exit (pass-through, abort, no findings, error) ends it. An unknown agent's stop never claims the pool. The main Stop claims the pool when no subagent is live: an active agent without a sign of life (SubagentStart, its own Write/Edit) for `SUBAGENT_IDLE_MS` (5 min) no longer holds it, so a subagent stopped by TaskStop or Esc (no SubagentStop) delays the main conversation's own FileChanged findings by at most that window, not for the 1 h stale bound. The same live set decides which agents the last-stop rule counts. A SubagentStop after a block (`stop_hook_active`) sweeps again when the agent has new journal records (edits made while it continued) and blocks it again with their findings; with none it passes and ends the agent. With two active agents the last stop receives the findings of files the other changed (a FileChanged event cannot be attributed to one agent). The same holds for the main conversation: while any subagent is active, changes the main conversation makes outside Write/Edit (for example through Bash) go to the pool too, and their findings reach the subagent's SubagentStop, not the main conversation.
- Verified with Claude Code 2.1.337 (background Agent-tool subagent, main turn ends while it runs): in 3 runs each of an Edit in a watched file (a), a Write then Edit of a new file (b), a Bash rewrite of a watched file with the main turn ending at once (c) and after a `sleep 20` (c2), no finding reached the main session while the subagent's SubagentStop blocked with it. Workflow agents: verified in 7 runs (Edit, Write then Edit, Bash), same result. Live runs were headless `-p` only, so the 20 s hold and the idle wake are covered by unit tests only.
- A carrier (`context`, `stop` block, `prompt_submitted`) takes whole reports from the outbox while they fit `MAX_CONTEXT_CHARS`, the rest stays queued; a report is never cut out of a joined text (its records were claimed, nothing lints it again). Journal records sort by their sequence number, never by the wall clock.
- A lint reports only when it covers the newest state of the file: unchanged during the lint, no newer journal record of that file and owner, unchanged after the quiet hold (`SETTLE_MS`, 20 s), and its own record claimed. Otherwise it reports nothing and leaves the records for the next lint or the sweep.
- A stop is blocked at most once per owner per set of edits (`settle/act` marker in memory, per owner; a SubagentStop whose agent edited again after the block clears the marker and sweeps those edits, so continuation edits are never dropped); `stop_hook_active` is text in a hook input and is normalised to a boolean.
- The idle wake runs only while the session is idle (between the main `turn.complete` and the next UserPromptSubmit), only when the mod knows the session is not headless (`CLAUDE_CODE_ENTRYPOINT` not starting with `sdk`; first source the mod's `$.env.get`, second the server's key answer), and submits the constant `WAKE_TEXT`.
- `UNIVERSAL_LINT_SETTLE_MS` is a test/perf seam, not a setting.

## Edit-range gate

- After an Edit, only diagnostics on lines of the file's not yet reported edits count. Diagnostics in other files and text without a located line are kept (fail open means report). An own-file parse error is kept wherever it is reported.
- The gate filters the tool's text after the run, before `truncate()`, with exact lines and no slack; it never changes `buildArgv` or `classifyExit`. `Write`, a missing or malformed patch, and a file with a line break jsdiff does not count are checked whole.
- The patch and the original file come from the engine's `tool.call` result after `next` (`result.structuredPatch` array, `result.originalFile` string), for Write and Edit alike; a Write's content comes from `result.content` too, never from the event (the model's text, before a PreToolUse rewrite).
- A new output format needs a location case and a test, or its findings pass ungated.

## Scope, watch list, FileChanged

- `scopedTarget` is the one scope rule for every event: resolved against the call's cwd (never `process.cwd()`), must exist, be lintable, lie with its real path strictly inside the real cwd and not be excluded.
- The scope base of a Write/Edit is `$.session.cwd()` read per edit in the mod's `tool.call`, never cached, never the project root by default.
- FileChanged skips, first match wins: `unlink`; out of scope; content equals the digest Write/Edit recorded; git says ignored or unchanged (a git failure lints); a git skip deletes the call's own journal record; while `index.lock` exists the gate waits (one `GIT_TIMEOUT_MS` deadline with `git status`); during a stopped merge/rebase, unmerged and staged-only files are skipped. The pool skip (payload `agent_id` is `POOL_AGENT`: journal record kept, no lint) comes after the git skips, so a git-clean or ignored file never leaves a pool record. The slot gate comes after these cheap skips, never before.
- The digest store records the content the tool wrote (from the payload), never the disk. It lives in the server, per session.
- The slot cap (an in-process FIFO semaphore) and the project-check lock exist for FileChanged only and are dedup, not debounce: PostToolUse and the skill driver take neither and never wait. Both are per session.
- The FileChanged watch list is fixed at SessionStart and CwdChanged; after EnterWorktree it still belongs to the start directory. Only Write/Edit is covered in a worktree.

## Which binary runs

- Selection order: the chain's first tool on `PATH`; else the nearest `node_modules/.bin/<name>` from the file's directory up to the cwd, never above it; else npx (its cached bin directly when fresh, otherwise `npx --yes <package>`). The plugin never rewrites `PATH` and only reads the npm cache.
- A local bin that cannot spawn falls through to npx; a timeout is not retried.
- `tsc` is looked up on `PATH` or in `<cwd>/node_modules/.bin` only; it has no npx fallback.

## TypeScript type check

- `.ts`, `.tsx`, `.mts`, `.cts` get a second, whole-project `tsc --noEmit -p <nearest tsconfig.json up to the cwd>`; solution-style tsconfigs are skipped; plain JS never triggers it.
- It is skipped only when oxlint really ran with a config whose `options.typeCheck` is `true`; a speculative `tsc` never runs.
- Trust the live exit codes (0 clean, 1 or 2 issues, anything else skip, plus the content pass for exit 1), not the documented enum. The build-info cache lives in the data dir, never in the cwd.

## YAML and Markdown line length

- yamllint and markdownlint get exactly their max-line-length rule switched off, and only when neither the project nor the user has a config for that tool. The config walks are deliberately not bounded at the cwd.
- markdownlint-cli2 gets `--no-globs` first, before any `--config` and the file.

## Languages

- JSON is not covered on purpose.
- JS/TS: the nearest config file picks eslint or oxlint (oxlint wins a tie in one directory); no config means no chain lint (`tsc` still runs); selection is by file name only. oxlint gets `-c <config>` and `--no-error-on-unmatched-pattern`; a selected but unavailable oxlint never falls back to eslint.
- CSS/SCSS: stylelint runs only when a stylelint config exists; exit 0 clean, 2 issues, anything else skip.
- PHP: phpstan, then psalm, `PATH` only; no `vendor/bin` lookup.
- Rust: probe `cargo-clippy` but spawn `cargo clippy --manifest-path <nearest Cargo.toml> -- -D warnings`; a missing clippy component falls back to `cargo check`.
- Go: golangci-lint, then `go vet`, with the file's package directory as target, `PATH` only.
- yamllint gets its target as `./<path relative to the spawn cwd>`, never absolute, and runs without `--strict`.
