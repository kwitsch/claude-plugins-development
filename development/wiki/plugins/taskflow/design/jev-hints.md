# jev-api hints: how taskflow's planner and ci-monitor ask and read jev-api

What the two jev-api hints of taskflow 3.5.9 ask, how their answers are read, which thresholds apply and what is and is not measured.

## Problem

- A `score` question's `confidence` is a spread measure that sits near 0 at a level border: the size calibration's earlier `score` question, accepted at `confidence >= 0.6`, passed that bar on 11% of 80 tasks (measured 2026-11-27, [size-calibration](size-calibration.md)). Until 3.5.8 the planner hint asked a `score` question over trivial/standard/complex and accepted it at that same bar (code, taskflow 3.5.8).
- Until 3.5.8 the CI hint read `confidence` on a `choice` answer. That is a different, lower number than `probabilities[choice]`, the field the size step reads (`src/hooks/size.ts`, `readAnswer`) (code, taskflow 3.5.8).
- That hint offered `base-broken`, which a log excerpt cannot decide: it needs the base branch's CI (decision 2026-11-29).
- Its result was thrown away: the `failedJobs` items of the CI result schema had no field for it, and both ci-monitor and ci-fixer got the hint (code, taskflow 3.5.8).

## Planner hint

- A `choice` question with the options `trivial`, `standard` and `complex` (the keys match the `complexity` enum of the plan), each with a one-line description plus a worked example, and the instruction "when it could be either of two neighbouring options, pick the larger one" (code, taskflow 3.5.9; decision 2026-11-29).
- Why the larger one: the plan's `complexity` picks the implementing model (`implModel()` in `build-task-implement.workflow.js`: `opus` for `complex`, `haiku` otherwise) and the per-task fixer reuses it, so rating a complex task too low sends it to haiku (code, taskflow 3.5.9).
- Reading rule: the first element of the result is read like the size step reads its answer: `type` is `choice`, and the complexity is the `choice` only when `probabilities[choice] >= 0.5`; `confidence` is never used; otherwise the planner judges itself (code, taskflow 3.5.9).
- The hint is appended only when `JEV_AVAILABLE` is set (unchanged).

## CI hint

- One hint, for ci-monitor only (decision 2026-11-29, headless advisor). ci-fixer makes no jev call: the service is deterministic (a second request on the same excerpt returns the same answer, see Samples), so a second call adds nothing. Without a recorded cause the fixer judges by itself, as before.
- A `choice` question with two options, `flaky-infra` and `code-caused`, asked once per failing job with the job's log excerpt as state; no `base-broken`.
- ci-monitor records the answer in two new optional fields of each `failedJobs` item: `cause` (enum `flaky-infra` | `code-caused`) and `causeProbability` (number). It writes them only from a jev-api answer (the picked `choice` and its `probabilities[choice]`), never from its own judgment, and omits both when jev-api is unavailable, fails or answers something else. Reason: `rerunSignal` trusts the fields (code, taskflow 3.5.9).
- The ship script already passes `failedJobs` unchanged to ci-fixer, so the schema addition is the whole plumbing (code, taskflow 3.5.9).

## Rerun signal

- `rerunSignal(failedJobs, rerunTried)` in `build-task-ship.workflow.js` is a pure function: true only when `rerunTried` is falsy, the list is non-empty and every job has `cause` `flaky-infra` and a numeric `causeProbability` with `RERUN_MIN_PROBABILITY <= p <= 1` (`RERUN_MIN_PROBABILITY = 0.7`, defined once).
- Anything else is no signal: a `code-caused` job, a job below the bar, a job without a cause or probability, a probability that is not a number in [0, 1] (NaN, Infinity, negative, above 1, a string), an empty or missing list, a rerun already tried.
- When true the script adds one sentence to the ci-fixer prompt ("jev-api rated every failing job as flaky/infra (p >= 0.7) and no rerun was tried yet: prefer a rerun, unless the excerpt plainly shows an error in the branch's code"). It is advisory: a rerun costs one of the two fix rounds, the fixer may still fix a plainly code-caused failure, and `rerunTried` stays the loop stop (with `MAX_CI_FIX_ROUNDS = 2` an endless rerun is impossible). A wrong signal costs at most one rerun round.
- The agent files carry no number: the threshold is code, so a test can execute it (code, taskflow 3.5.9).
- Executed test: `rerunSignal: a rerun is preferred only when none was tried ...` in `taskflow/tests/plugin-shape.test.ts` slices the helper out of the built script and runs it with `node:vm` (both sides of 0.7, mixed list, `rerunTried`, out-of-range values); it fails when the `!rerunTried` term, the `RERUN_MIN_PROBABILITY` comparison, the `<= 1` bound or the `flaky-infra` cause check is removed (mutation run on the built script, 2026-11-29: each mutant fails one test, the original passes).

## Thresholds

- Planner, 0.5: not measured; reuses the size step's threshold. The size step's bucket numbers (accept rate, exact rate) belong to the size question, not to the complexity question.
- CI rerun bar, 0.7: not calibrated. No measurement of the cause question exists.
- Each has one code comment naming the bar. A wrong value costs "the planner judges itself" or one extra rerun round, never more.

## Samples

Two live samples (Claude Code 2.1.332, `(measured 2026-11-29)`), recorded as samples, not a calibration; both used the two-option request (`flaky-infra` / `code-caused`):

- The log line `npm ERR! network ETIMEDOUT while fetching registry.npmjs.org` returned `flaky-infra` with `probabilities[choice]` 0.9727059699581353, twice, identical. So the service is deterministic for an identical request.
- An assertion-failure excerpt (`AssertionError: expected 8 to be 2`, one failed test) returned `code-caused` at 0.904.

Two data points say nothing about accuracy or about where 0.7 falls.

## Live check of 3.5.9

- Live check of 3.5.9: on the final branch head (live 2.1.332, 2026-11-29, built plugin via `claude -p --plugin-dir taskflow/plugin`, user settings loaded so jev-api answered; `--plugin-dir` won over the installed taskflow, its plugin root was the worktree).
- CI hint: passed. The built `build-task-ship` on a scratch PR (#177) against an orphan scratch base whose one-job workflow failed with an npm `ETIMEDOUT` log on the first attempt only: ci-monitor sent the two-option `choice` request and got `flaky-infra` at `probabilities[choice]` 0.976, its return carried `cause: flaky-infra` and that `causeProbability`; the ci-fixer prompt held the rerun-signal sentence; the fixer ran exactly one `gh run rerun 46232687506 --failed` and no edit, commit or push; attempt 2 passed and ship ended `shipped`, CI `passed`, `fixRounds: 1`. PR #177 was closed and both scratch branches deleted.
- Planner hint: not used. The built `build-task-plan` with `JEV_AVAILABLE: true` on a three-task spec of clearly different weight gave the planner the new `choice` hint, but the planner made no `ToolSearch` or jev-api call (10 tool calls: Read, Glob, Write, the structured output) and rated the tasks itself (`trivial`, `trivial`, `complex`, matching their weight). A prompt hint is optional for the agent, so the complexity answer is not guaranteed to come from jev-api; a mod tool like `size-task` (jev-api first, then a fallback) would make it deterministic. Not done here: it needs a calibration corpus first.

## Residuals

- Mixed failing jobs: no signal unless every job qualifies; the fixer judges as before.
- The haiku ci-monitor has to call jev-api once per failing job and copy the answer fields; whether it does is unverified until the orchestrator's live check. Bad or missing values are safe: the fields are optional, `rerunSignal` rejects bad values and the effect is advisory.
- One request per failing job costs one call each.

## Rejected alternatives

1. Keep the planner on `score` and only lower the bar (e.g. `confidence >= 0.1`): `confidence` of a score is near 0 at a level border, so a low bar accepts exactly the border cases where the rounded score is the mean of two neighbours. A `choice` has per-option probabilities with a measured reading pattern for the size question.
2. Drop both hints: the plan's `complexity` selects the implementing model, so a cheap, deterministic second opinion has value.
3. Let ci-fixer apply the rule itself (threshold in `ci-fixer.md`, its own jev call): a threshold in an agent file is prose a model must apply and no test can run; the fixer's call on the same excerpt gives the same answer.
4. Let ci-monitor act on the answer (a new status, or the script reruns directly): the monitor is read-only by instruction, the script has no rerun path and the fixer owns the single `rerun` action and the `rerunTried` guard.
5. Keep the `base-broken` option: whether the base branch is already red needs the base's CI, so any answer from a log excerpt is a guess; ci-fixer's "out of scope" branch keeps handling it with real evidence.

## Not verified

- This page was written before the orchestrator's live check of the workflows. Apart from the two direct samples above it claims no live result, and says nothing about how the planner or the monitor handle the answers in a real run.
