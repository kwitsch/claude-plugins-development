# taskflow

Spec-driven design and delivery pipeline. `build-task` is the inline orchestrator (design, spec, plan, wave-parallel implement, review, ship); `design-task`, `spec-task`, `plan-task` are its internal steps, `review-task` is its review step and also user-invocable, `dispatch-task` runs build-task in a background worktree session. Decisions are `AskUserQuestion` calls; with `--headless` the `decide` plugin (a declared dependency) is in headless mode and decides them. Each skill's contract is its `SKILL.md`; each build-task script's contract is the `workflows/*.md` beside its skill.

## Contracts between components

- Scripts in `assets/workflows/` run by plugin workflow name (`Workflow({name: "taskflow:build-task-<name>", args})`, `taskflow:review-task-stages`), never `scriptPath`.
- Scripts leave session-temp files (`explore-`, `draft-`, `spec-`, `plan-<slug>.md`, `implement-<slug>.json`, `pr-body-<slug>.md`) and return only their paths plus the small fields checkpoints and the final report need. Skills never read those files: they thread absolute paths into later scripts, whose agents read them. build-task writes `review-<slug>.json` itself after running `taskflow:review-task` via the `Skill` tool with `--spec=<SPEC_PATH>` (review-task decides spec conflicts itself).
- The scripts' `model` option overrides an agent's frontmatter model, so size-driven models still work. Agents are `INTERNAL ONLY` (frontmatter `description` is exactly that) and always named explicitly via `agentType` / `subagent_type`. `designer` has two callers: the design script and design-task's direct dispatch.
- Prompts for roles without an `agentType` are inline.
- Tool hints: skills read `mcp__taskflow__get-environment` and pass `GRAPHMIND_AVAILABLE`/`REPO_PATH` (review-task: `ENV`) to the scripts, which append the graphmind hint (gated on it) to the agents that benefit; the jev-api hint is not gated. get-environment is the only availability probe, scripts never probe (`ENV.graphmind` = graphmind's tools listed and `graphmind which` exit 0 in the session cwd). Its answer is cached per session id, cwd, compaction and graphmind listing, and only complete answers are cached. jev-api is a declared plugin dependency (`claudePlugin.dependencies`), so the jev-api hints (planner complexity, ci-monitor failure cause) are always appended; a missing or refused tool means no answer. They read a `choice` question at `probabilities[choice] >= 0.5`; neither threshold is calibrated.
- Size (`S`/`M`/`L`/`XL`): the `Size` stage of `build-task-design.workflow.js` (also `spec-task`/`review-task` without `--size`) calls the mod tool `mcp__taskflow__size-task`, which uses jev-api (calibrated `choice` question at `>= 0.5`), else a plain model call (`FALLBACK_MODEL`) with the same descriptions; the agent's own reasoning is only the safety net, no result twice means `M`. Wording, threshold and model are measured: re-measure before changing them. All size-driven choices derive from it: designer/spec writer/planner model and effort (one fixed table, see `.claude/rules/workflows.md`) and the review level (build-task passes `--size` to `review-task`, which alone maps it to the `code-review` level).
- design-task: every `blocked` result goes through a decision (`AskUserQuestion`); a re-explore answer re-runs the whole workflow, every other answer dispatches only `taskflow:designer` via the Agent tool (no design reviewer). Skills hand results to the caller as values held in the conversation, not a printed line; the return never ends the turn.
- review-task: refuses a detached HEAD and the base branch; commits nothing once HEAD has left the work branch (re-attaches only a HEAD detached at the branch tip); never pushes. `--size` maps `S`/`M`/`L`/`XL` to `medium`/`high`/`xhigh`/`max`.
- Decisions: skills print the context as a bullet list and call `AskUserQuestion`. `build-task --headless` runs `decide:headless on` once (the mode stays on); the skills get `--headless` as a marker for their caps and stop rules. With the mode on, decide's mod denies `AskUserQuestion`: the skill writes the open questions into its final answer, ends the turn there and takes the decisions from the prompt decide sends back. The `advisor` flag of get-environment has no consumer in taskflow any more.
- `dispatch-task` is self-contained (no reference to another plugin), rule `.claude/rules/dispatch-task.md`.
- `src/bin/ship-pr.ts`: Ship's push and PR/MR create-or-update (run by `shipper`); runs the merge check in-process (`ensureMergeable` from `src/bin/mergeable.ts`). One JSON line on stdout for every exit (0 created/updated, 1 blocked, 64 usage), one 540 s deadline, each spawn at most 120 s; never force-push, merge, auto-merge or retarget.
- `src/bin/ship-ensure-mergeable.ts` is a standalone merge-state remediation tool that nothing in the plugin calls; shares `mergeable.ts` (no work at import) with `ship-pr.ts`. Auto-updates a `behind` branch, auto-resolves `-X ours`-clean conflicts; never force-pushes, never checkout --ours/--theirs. Its args, env, exit codes 0/1/64, stderr texts, the one `mergeState=` line and jq `//` quirks are those of the original bash script plus a 120 s per-spawn timeout.
- jev-api's `request` (`mcp__plugin_jev-api_jev__request`, `TOOL_NAMES.jevApi`) is an MCP tool under Claude Code's permission check: the one `tool.check` hook allows only taskflow-origin calls of it over a bare `ask` (never a `deny` or a rule's `ask`); model calls (planner, ci-monitor) keep the normal check and read a refusal as no hint (user decision: no any-origin allow).

## Constraints

- A new or renamed file under `assets/workflows/` or `assets/skills/*/workflows/` must be added to `pluginBuild.assets` in `package.json`, or the CI layout check fails.
- Pipeline files live in the session scratchpad and are written with the Write tool only, the one retry too; no Bash write path (heredoc, printf), because the worktree-isolation guard refuses it. Rule `workflows.md`.
- Explore scribe (`explore-scribe`): reports the lens header/footer names that `check-file` answers (a full Read-back only when the tool is missing or fails); the script compares them with the expected lenses instead of a byte count.
- Persist scribe: reports `bytes`; ship's result-files check tests `exists && bytes > 0` from `check-file`. A tool answer is final; `wc -c` / `test -s` run only when the tool has no schema or the call fails.
- Every `assets/agents/*.md` starts, right after the frontmatter and title, with the verbatim "No narrative text between tool calls" paragraph; every agent except `pr-author.md` also carries the English final-message sentence ("Write that final message in English, ..."). Copy both from an existing agent into a new one. Inline workflow prompts carry the same rule as `NO_NARRATION` (rule `workflows.md`).
- Agent `tools` allowlists in frontmatter: agents holding Read/Grep/Glob that write nothing are read-only by instruction only (Bash can write). The LSP hint is a static paragraph in the bodies of `designer`, `design-reviewer`, `planner`, `branch-reviewer`, not a script hint. Graphmind tools sit behind a flag-gated hint for pr-author; `spec-writer`, `explore-scribe`, `ci-monitor` get none.
- No `userConfig`: `claudePlugin` in `package.json` holds only `dependencies: ["jev-api", "decide"]` (no `userConfig`, deliberately): no skill runs from a hook or other unattended trigger, so there is no automatic behavior for a toggle to suppress. `dispatch-task` is `disable-model-invocation: true`.

## Generated pipeline artifacts are always English

- Covered: the pipeline files (`explore-`, `draft-`, `spec-`, `plan-<slug>.md`, `implement-<slug>.json`, `review-<slug>.json`) and every agent's final report/structured output, regardless of the task text's language. Enforced by the final-message rule ("Write that final message in English, whatever the language of the task or its inputs; commit messages are not covered."): `NO_NARRATION` in every script, the opening paragraph of every agent except `pr-author`, plus explicit English instructions in `designer.md`, `planner.md`, `spec-writer.md` and the spec script's prompt. The explore file holds only explorer reports (no raw task text); the scribe adds no prose of its own.
- Not covered (human-facing, keep the repo/user language): `pr-body-<slug>.md` and the PR/MR title (`pr-author.md` "Match the repo's documentation language"), commit messages, the final report (`SKILL.md` step 5), code and comments written into the user's repo.

## Resuming inside an existing worktree/PR

- `build-task` step 1 (without `--skip-branch-check`) creates a `feature/<slug>` worktree via `EnterWorktree` `name` plus `git branch -m` (never `git worktree add` + `path`: `ExitWorktree` cannot remove such a worktree) only when the current branch IS the base branch; otherwise it stays on the current branch, including an already-checked-out worktree with an open PR/MR.
- Ship's create-or-update then updates that PR/MR (`gh pr view <branch>` or the GitLab `merge_requests?source_branch=` lookup) instead of opening a new one.
- `worktree-merger` checks "is the merge-target branch checked out here" (`git branch --show-current`), never "is this the primary repo root, not a worktree": the latter would silently merge into the wrong branch here.
- A non-isolated `agent()`/Agent-tool dispatch from a worktree-isolated session resolves `pwd` and `git rev-parse --show-toplevel` to that worktree, so no checkout-path threading is needed. The bridge/remote-control cwd-defaults-to-primary-root behavior is a different path; do not conflate them.

## Rules

- `.claude/rules/workflows.md` (loads with `assets/workflows/**`): models, `NO_NARRATION`, designer prompt, result files, graphmind path, resumability, verification gate.
- `.claude/rules/dispatch-task.md`: dispatch-task constraints.
- `.claude/rules/skill-md.md`: SKILL.md plugin-root capture and `!`-injection.

## Tests

- `test/*.test.ts` pin literal strings of this file, the rules and the assets (`plugin-shape.test.ts`): grep `taskflow/test/` before renaming or moving a section.
- `src/hooks/own-call-check.test.ts` is a second, vitest-only test file on `register.ts` that drives `tool.check` by hand (the kit cannot yet raise a check with a plugin origin); it does not run on the built `register.js`.
- `claude-tests/copies.ts` holds literal copies of a few `src/` constants (no `src/` import), kept in sync by `src/hooks/world-drift.test.ts`. Constraints: `.claude/rules/hook-tests.md`.
