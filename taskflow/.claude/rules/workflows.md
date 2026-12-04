---
paths:
  - "assets/workflows/**"
---

# Rule: taskflow workflow scripts

`*.workflow.js` files — build-task's five `build-task-*.workflow.js` scripts and review-task's `review-task-stages.workflow.js` in `assets/workflows/` — are excluded from the root `oxlint.config.ts` (`ignorePatterns`, `**/*.workflow.js`): Workflow-tool scripts run inside an implicit async wrapper, so top-level `await`/`return` are valid there but not parseable as a standalone ES module. They ship byte for byte; each one is listed in `pluginBuild.assets` of `package.json`.

## Model assignment

- No model tier is pinned: every role floats on its family alias (`haiku`/`sonnet`/`opus`). Do not reintroduce a pinned ID (`sonnet`/`haiku` were always bare); the tests sweep the plugin for one.
- `haiku` is the default tier for fixed roles; `sonnet`/`opus` only where a script's `MODELS` (or `implModel()`/`reviewModel()` in implement) says so. The `MODELS` object at the top of each script is the single place to change a fixed assignment.
- The file-writing agents (designer, spec writer, planner) get model and effort per run from one fixed size table (designer: the result of the design script's `Size` stage; spec writer and planner: the `SIZE` arg): `S → sonnet/medium`, `M → sonnet/high`, `L → opus/medium`, `XL → opus/high`, unset or unknown → `M`. Their reviewers (design reviewer, spec reviewer, plan checker) run on the same model at effort `medium`. The table is a `{model, effort}` constant in each of the three scripts and in design-task's direct designer dispatch (`assets/skills/design-task/SKILL.md` step 5): keep them identical. No tier above `opus`.
- The explicit `agent()` `model` option always wins over the agent frontmatter `model`.
- `review-task-stages.workflow.js` sets its own `MODELS`. review-task passes the helpers' availability from `get-environment` as `ENV`; the script adds the ponytail, chisle and coderabbit review jobs and the graphmind hint only when `ENV` says so, and never probes itself.
- The code-review job of `review-task-stages.workflow.js` is the one job without a schema: its answer is parsed by `parseReview` and `codeReview` dispatches it once more unless the first answer is a parsed `ok`. Keep it that way; every other job there keeps its schema.

## `NO_NARRATION` on inline prompts

- Roles dispatched through a plugin `agentType` carry the rule in their `assets/agents/*.md` system prompt. Every other prompt in every script (including `taskflow:branch-reviewer` jobs and inline simplify/fixer prompts in `review-task-stages`) is inline and prefixed with `NO_NARRATION`.
- Role agents are named only by `agentType`; no prompt of theirs points at a role file.
- Each script defines `const NO_NARRATION = "…"` (wording identical in every script and to the rule in `assets/agents/*.md`) near the top. Add the same prefix to any new inline (non-`agentType`) prompt in any workflow script.
- `agents/pr-author.md` deliberately lacks the English final-message sentence and its prompt in `build-task-ship.workflow.js` carries no `NO_NARRATION`: its outputs (PR/MR title and body) follow the repo's documentation language.
- The built-in `agentType: "Explore"` path (`explorerPrompt` in `build-task-design.workflow.js`) carries the rule only in the per-call prompt text.

## Designer prompt (`build-task-design.workflow.js`)

- The designer prompt states that `keypoints` and `openQuestions` are separate structured-output fields — `openQuestions` must never be embedded as text/tags inside `keypoints`. `runDesigner`'s retry (`hasContaminatedKeypoints`) also retries a schema-valid result whose `keypoints` still contains `<openQuestions` or `</invoke`. `agents/designer.md` states the same rule.
- design-task's direct dispatch has no schema: its prompt asks for the same fields as one JSON final message, and the skill applies the same contamination check with one retry.

## Ponytail reuse ladder

- `agents/designer.md` and `agents/design-reviewer.md` embed ponytail's reuse ladder as static prose: no runtime `Skill`/`dependencies` reference to ponytail.

## Result files and the scribe

- `persist()` (implement) has a scribe that writes with the Write tool to the absolute scratchpad path, then reports the `bytes` that `mcp__taskflow__check-file` answers (`wc -c` only when the tool has no schema or the call fails); the one retry is the same Write call (the isolation guard checks Bash command text, not Write); only the exact byte count or one more (a trailing newline) passes.
- A failed write is an explicit `status: "error"` whose return still carries what the skill needs (Implement: `tasks`/`waves`/`results`/`minorFindings`).
- The explore scribe (`taskflow:explore-scribe`) Writes the script-built text and returns the lens names `check-file` (`lenses: true`) answers for its `## Lens: <name>` headers and `_End of lens: <name>_` footers (a full Read-back only when the tool has no schema or fails); the `Scribe` phase fails unless both lists equal the expected lenses in order. The one retry re-checks a written file and rewrites an unwritten one.
- Ship's result-files check passes a file only when `mcp__taskflow__check-file` answers `exists && bytes > 0` (`test -s` only when the tool has no schema or fails) and fails closed. A tool answer is final in all three checks; a fallback never re-checks an answer.
- `build-task-ship.workflow.js`'s pr-author writes `PR_BODY_PATH` with Write, its retry too. No Bash-based write path anywhere (no heredoc, no printf).
- The implementer, reviewer, fixer and verification gate prompts in `build-task-implement.workflow.js` end with `BASH_SHAPE_HINT`, and so does the gate fixer prompt.

## Conditional graphmind path (build-task explorers, delivery planner)

- `build-task-design.workflow.js` and `build-task-plan.workflow.js` derive a module-level `USE_GRAPHMIND` from the `GRAPHMIND_AVAILABLE` + `REPO_PATH` args; a set flag without an absolute `REPO_PATH` fails with a `stage: 'args'` error before any agent runs.
- Explore: when true, each subsystem runs the inline `graphmindExplorePrompt` (graphmind tools with `project` = `REPO_PATH`, Read/Grep/Glob fallback); when false, the built-in `agentType: "Explore"` path via `explorerPrompt`. Both return the same `EXPLORE_SCHEMA`. Memory is searched once by `graphmindRecallPrompt` after the explorers and written as the lens `graphmind memory` (omitted when empty; a scout lens of that name is a `Scout` failure). Under graphmind the scout runs as a default subagent with a `gmHint` (read-only by instruction), otherwise on `agentType: "Explore"`.
- Plan: a conditional paragraph in `plannerPrompt` only (the planner prompt is inline and carries `NO_NARRATION`). The spec script never uses graphmind; the design script's designer and design reviewer and the implement and ship scripts get only the tool hints (ship: ci-fixer and pr-author).
- Availability comes only from the `mcp__taskflow__get-environment` call in the build-task, design-task and plan-task skills, threaded in via `args` together with `git rev-parse --show-toplevel`; the scripts never self-probe.

## Resumable spec and plan scripts

- `build-task-spec.workflow.js` and `build-task-plan.workflow.js` are resumable via `USER_INPUT` (non-empty = resume; the JSON string of every decision so far plus the triggering findings, binding for writer and reviewer) and return `user_input_required` (`reason` `conflict` | `rounds_exhausted`) instead of an error. Their review schemas (`SPEC_REVIEW`, `CHECK_VERDICT`) have the `conflict` severity with `options`. The `spec-task` and `plan-task` skills run them.
- `build-task-design.workflow.js` is not resumable: every run is a full run, and every failure after the args check is `status: "blocked"` with decide-ready `questions`. design-task answers every non-explore decision with a direct designer dispatch.

## Verification gate (`build-task-implement.workflow.js`)

- `GATE_RESULT`, `gateEvidencePath`, `gatePrompt`, `runGate` and `gateSummary` are declared before the baseline gate call, which sits between `let implementFailed = false;` and the wave `for` loop.
- A baseline that is not `green` (red, blocked, or null twice) returns `stage: "Gate"` before wave 1; never add an allow-list of base failures or compare failures away.
