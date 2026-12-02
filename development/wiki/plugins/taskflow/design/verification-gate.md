# Verification gate: how build-task plans tests and checks the branch before review

How taskflow 3.6.0 makes build-task test-first in the plan and green before review: the planner's `## Verification toolchain` section, plan check 6, the implement script's strict baseline and final gate, the coverage rule, the rejected alternatives and what is not verified.

## Plan side

- The planner detects the target repo's Setup, Test, Lint, Format check and Coverage commands (manifest scripts, tool config files, the lockfile, CI workflow files, the repo's `CLAUDE.md` and README) and writes them as five fixed lines under `## Verification toolchain`, directly after `## Global Constraints`; nothing found → `none` (code, taskflow 3.6.0).
- Every task that adds or changes behavior lists a test in the detected framework; its verify step runs Lint and the Format check of the task's own files (code, taskflow 3.6.0).
- `**Test:** none — <reason>` is valid only for a task with no behavior change, or for every task when the Test line is `none`; a behavior task in a repo with a test framework always needs a test (decision 2026-12-02, user).
- Plan check 6 enforces the section and the per-task test rule; its violations are `blocking`, so the existing single revision round applies (code, taskflow 3.6.0).
- The planner never adds a test framework or a coverage tool to a repo that lacks one (decision 2026-12-02, user).

## Gate

- `gate:baseline` runs Setup, Test and Lint on the untouched work branch before wave 1 and records `head`, the diff base of the format and coverage scopes; the implement script takes no `BASE_BRANCH` (code, taskflow 3.6.0).
- Strict baseline: any result other than `green` (red, blocked, or null twice) returns `stage: "Gate"` before any task runs. No allow-list of base failures and no "only new failures count" comparison (decision 2026-12-02, user: "all green"). The baseline gets no fix round: a red base is outside the change's scope.
- `gate:final` runs after the last wave on the merged branch, only when no task failed: Setup, the whole test suite, Lint, the Format check of the changed files and the coverage check. Red → one `fix:gate` round → `gate:recheck`; anything other than `green` → `stage: "Gate"`, review-task and ship do not run (code, taskflow 3.6.0).
- The gate fixer is a dedicated `gateFixerPrompt(failures)` (fix the failures, add the missing test, commit, never weaken a test or setting); the same forbidding sentence is also in the per-task `fixerPrompt` (code, taskflow 3.6.0). The first version reused the per-task fixer with a pseudo task; review finding F16 replaced it.
- A `green` result that lists failures or failed checks is inconsistent and gets the fix round like red; `blocked` or null gets none (review finding F20). The baseline gate reports under the `Gate` phase like the others (F18).
- Every gate run, baseline included, returns `blocked` on a dirty start tree, because the cleanup below restores tracked files and would otherwise discard a user's uncommitted edit (code review finding; build-task skips its own clean check under `--skip-branch-check`).
- Tree cleanup: a tracked file modified by a Test, Lint, Format check or Coverage command is restored and counted as a failure; Setup may normalize a lockfile, so it only names the file. Untracked files a command created are moved into `SCRATCH_DIR`, never deleted (F5, F9).
- Toolchain lines wrap each command in backticks and the gate runs only that text, so the trailing note is never run (F13). `Accept the plan as is` is not offered while a check 6 finding remains (F8). A baseline error also names a wrong plan command as a possible cause (F7).
- The gate and its fixer run on `sonnet` (`MODELS.gate`): changed-line coverage needs judgment and the fixer writes tests across tasks (decision 2026-12-02, user).
- Evidence: `gate-evidence-<branch slug>-<label>.txt` in `SCRATCH_DIR` (label `baseline`, `final`, `recheck`), the tee convention of the test-evidence files, overwritten per run; the result file carries `gate: {status, head, checks, evidencePath}` (code, taskflow 3.6.0).
- Green means every applicable check ran: a setup failure skips the later checks, so the gate is red. Apart from `none` lines the only skips are the format check at the baseline and with an empty changed-file list (code, taskflow 3.6.0).
- Every gate declaration precedes the baseline call: a `const` used before its declaration throws a `ReferenceError` only at runtime, and no harness runs workflow scripts; a shape pin checks the order (code, taskflow 3.6.0).

## Format scope

- The Format check runs only on changed files through the `<files>` placeholder; Test and Lint run on the whole repo, because a change can break untouched files through types or imports (decision 2026-12-02, user).
- Reason: a whole-repo `dprint check` reported 10 unformatted files on the base, e.g. `.github/scripts/test-set.sh` and `dprint/src/mcp/format.ts` (measured 2026-12-02); with the strict baseline a whole-repo check would stop every run. A task that touches an unformatted file formats it whole.

## Coverage rule

- A changed file counts as covered only through test lines added or changed on the branch that target it; a test file whose changed lines only assert on other files covers nothing (decision 2026-12-02, user).
- A file with a runtime harness (`src/` module, CLI, hook, built entry) needs a test that imports it or runs it through its public entry, plus at least 80% of its added or changed executable lines when the repo already has a coverage command; a shape or pin test never counts (decision 2026-12-02, user).
- A file without a runtime harness (a `*.workflow.js` only the Workflow tool runs, agent and skill assets) is covered by a test that reads it and asserts on its content or path (decision 2026-12-02, user).
- The 80% threshold is an assumption, not measured: 100% is brittle for defensive branches, and without a coverage tool no line threshold applies (decision 2026-12-02, user).

## Rejected alternatives

- B, a per-task gate in `runTask` plus a post-merge gate per wave: every isolated worktree is a fresh checkout without `node_modules` or build output, so N tasks cost N full setup and suite runs, and only an end gate sees the integrated result (decision 2026-12-02, user).
- C, the gate inside review-task: review-task has no plan and so no detected toolchain; a re-check after its Simplify and Fix commits is a follow-up (decision 2026-12-02, user).
- D, deterministic detection as a mod tool plus a coverage diff script: every ecosystem's conventions and every coverage report format would be hard-coded (decision 2026-12-02, user).
- E, a baseline that only records `head`: a red base would surface only after every task ran, and the gate fixer would repair breakage the change never caused (decision 2026-12-02, user).
- F, a whole-repo format check after fixing the format debt: debt is common, and here it belongs to other plugins' build inputs (decision 2026-12-02, user).
- G1, import or run only: workflow scripts and prompt assets could never be covered. G2, any test that reads the file: string pins on `src/` code prove nothing. G3, a runtime harness for workflow scripts: too large. G4, file-level test matching: one shape-test file would cover every asset (decision 2026-12-02, user).
- H, an allow-list of base failures: needs failure ids, counts and a comparison step, and an allow-listed setup failure would turn the gate green without running anything (decision 2026-12-02, user).

## Residuals

- review-task's Simplify and Fix commits land after the gate; CI on the PR is the backstop (decision 2026-12-02, user).
- A red or flaky default branch stops every run at `gate:baseline`; the user reruns or fixes the base (decision 2026-12-02, user).
- Runtime cost: two or three full setup-and-suite runs per build-task run (code, taskflow 3.6.0).
- One Bash call is limited to 10 minutes; a longer suite needs the planner to split Test into several exact commands (docs).
- Shape-test coverage of harness-less files proves the text exists, not the behavior (decision 2026-12-02, user).

## Not verified

- No live `/taskflow:build-task --headless` run of 3.6.0: the detected toolchain for this repo (`pnpm install`/`pnpm -r build`, `pnpm -r test`, `pnpm lint`, `dprint check --allow-no-files <files>`, Coverage `none`), the `Gate baseline green at <sha>` log line, the `gate:final` label and `gate.status: "green"` in `implement-<slug>.json` are not observed.
- That `pnpm lint` and `pnpm -r test` are green on `main` is assumed from CI, not checked by a baseline run.
- The gate's runtime behavior has no unit test: workflow scripts run only under the Workflow tool; the shape pins cover the text only.
