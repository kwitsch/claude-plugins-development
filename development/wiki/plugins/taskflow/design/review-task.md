# review-task: how taskflow reviews a branch

Why `review-task` reviews a branch with the bundled `simplify` and `code-review` skills inside a four-stage workflow script, how the size maps to the `code-review` level, how spec conflicts are decided, what `get-environment` detects, what was given up, and why build-task writes the review result file itself.

## Decision (2026-11-28, taskflow 3.5.2; user decision after probes, not a user choice between listed alternatives)

- Failure (live 2.1.332): in review-task run 1 the `code-review` job, a workflow agent `taskflow:branch-reviewer` with a schema at level `high`, returned only "Skill execution completed"; the job answered status `failed` quoting that message, the script returned `error` stage `review` ("the code-review job failed") and build-task step 4.3 stopped before Ship. `code-review` is a forked skill; `simplify` and `ponytail:ponytail-review` ran inline inside workflow agents in the same run and worked (live 2.1.332).
- Evidence (live 2.1.332, 2026-11-28): with a schema 2 of 6 workflow jobs failed (run 1, and 1 of 3 copies of the exact 3.5.0 job: schema, `opus`, `branch-reviewer`, level `high`; run 2's own 3.5.0 review job and one `medium` probe answered); in both the fork called the job's `StructuredOutput` tool (the failing forks' tool lists named `StructuredOutput`). Without a schema 0 of 10 failed (level `medium` twice, `high` eight times, six of them the 3.5.2 job prompt and parser) and `agent()` returned the final message as a string each time (the working forks' tool lists named Bash/Read or SubagentHandback). The schema is the likely cause, not a proven one.
- Chosen: the code-review job runs without a schema and ends with one JSON object `{status, reason, findings}`; the script parses it fail-closed (`parseReview`: strip a code fence, `JSON.parse`, validate the shape) and dispatches the job once more (`codeReview`, label `code-review:retry`) whenever the first answer is not a parsed `ok` (unparsable, completion-only or a parsed `failed`: both live failures were a parsed `failed` quoting the completion message). The second answer is final; anything but `ok` there is the review-stage error `the code-review job failed: <reason>`, so build-task step 4.3 reads the same report as before. The other jobs keep their schemas; the single `full` run, `LEVEL`, the 2-round fix cap and the size to level table are unchanged.
- Rejected: (A) a MODE split with the code-review run through the Agent tool in SKILL.md (a larger, breaking contract change for a failure tied to the job's schema, and the report would be hand-parsed in the skill anyway); (B) keeping the schema and only retrying (with a schema 2 of 6 jobs failed and both forks called `StructuredOutput`, a retry could repeat it); (C) running `Skill(code-review)` in the main session (the large report lands in the main context and the read-only allowlist is lost) or adding `Agent` to `branch-reviewer` (breaks the pinned allowlist and was shown not to be the cause); (D) a prompt-only rule that a completion-only result is `failed` (does not recover the run: the job already answered `failed` in run 1).
- `simplify` and `ponytail:ponytail-review` ran inline in workflow agents and worked (live 2.1.332); a skill answering only a completion message counts as failed for them (one prompt sentence each).

## Decision (2026-11-28, taskflow 3.4.0; headless build-task run, design settled by the workflow, not approved by the user)

- `review-task` ([SKILL.md](../../../../../taskflow/assets/skills/review-task/SKILL.md)) takes `--spec=<path>` and runs the workflow script `review-task-stages` ([script](../../../../../taskflow/assets/workflows/review-task-stages.workflow.js), [usage](../../../../../taskflow/assets/skills/review-task/workflows/review.md)) by name: Simplify (bundled `simplify`, one commit), Review (read-only jobs in parallel: `code-review <level>` always, `ponytail:ponytail-review` and `coderabbit review --agent` when `get-environment` reports them), Organize (dedupe, severity `critical`/`major`/`minor`/`trivial` or dismiss, and with a spec a check of every fix and of the simplify commit), Fix (fixer commit plus rereview, at most 2 rounds).
- Why a script: parallel review jobs, organize batches and a bounded fix/rereview loop written as SKILL.md prose would be fragile and would fill the main context with every finding. Workflow scripts cannot call skills or ask, so the skills run inside agent jobs, and the script returns the spec conflicts instead of asking. Inline skills (`simplify`, `ponytail:ponytail-review`) run in workflow agents and worked; a forked skill (`code-review`) in a schema'd job returned no report in 2 of 6 jobs (live 2.1.332, see the 3.5.2 decision).
- Spec conflicts are never fixed by the script: review-task puts each one to `decide` ("Fix against the spec" / "Keep the spec implementation"; the simplify commit: "Keep" / "Revert with git revert") and sends the chosen ones back to the same script with `MODE: "fix"`. A failed spec-check job counts its findings as conflicts (asked, not silently fixed). build-task passes `--spec=<SPEC_PATH>` and dropped its own per-commit reversal question, so the user is asked once.
- One read-only agent, `branch-reviewer`, runs every review, organize, spec-check and rereview job (12 agents); the simplify job and the fixer are inline prompts with all tools.
- Rejected: (A) everything inline in SKILL.md (the 3.0.0 design, extended): not the requested workflow with stages, prose orchestration of parallel jobs is fragile, every finding lands in the main context; (B) four stage scripts chained by the skill: four `pluginBuild.assets` entries and contracts, findings crossing every stage boundary through args; (C) one script that returns `user_input_required` for spec questions and resumes: a resume re-runs from the top unless every stage result is persisted, a fix-only entry is the shorter equivalent.
- The 3.0.0 choice "SKILL.md only, no workflow script" below is superseded, and so is its rejected option (D), a review workflow script: the parallel jobs, organize batches and the fix/rereview loop now need one.

## Decision (2026-11-27, user-approved spec; superseded in part by 3.4.0)

- `review-task` committed every pending change (`git add -A`), then ran Claude Code's bundled `/simplify` and `/code-review <level>` with its fix flag over `<base>...HEAD`, one commit per pass. build-task step 4.3 calls it with the size from design-task; standalone users get the same behaviour.
- It replaced the `changes-audit` skill and build-task's review script. The in-plugin engine was deleted: the `changes-review` and `build-task-review` workflows (two ~600-line copies kept in step by hand), the `review.md` usage doc and the `review-finder`, `review-verifier` and `fix-applier` agents (13 → 10 agents). Removing the `/taskflow:changes-audit` command made it a major version (3.0.0).
- Then: SKILL.md only, no workflow script (superseded). Rejected then: (B) wrap the existing engine, (C) engine plus both bundled skills, (D) a review workflow script.
- simplify runs before code-review, so code-review checks the simplified code (kept in 3.4.0).

## Size → level

- Mapping: `S` → `medium`, `M` → `high`, `L` → `xhigh`, `XL` → `max`. It lives once in the review-task SKILL.md, plus the matching test literal and the `taskflow/CLAUDE.md` bullet, so it is cheap to retune.
- One level per size, so the four sizes give four depths. `low` is skipped because even an S change gets a real review; `ultra` is excluded because it is a cloud review.
- XL reaches `max` although `.claude/skills/bughunt/SKILL.md` uses `/code-review high` and `.claude/skills/perf-worklist/SKILL.md` caps at `high` ("never `max`"): both run a review once per batch of many jobs, where the cost multiplies, while review-task reaches `max` only for a repository-wide change, where the extra depth is warranted.
- Without `--size`, review-task feeds `mcp__taskflow__size-task` the commit subjects and the diffstat, without `subsystems`. The tool is calibrated on task descriptions, not diffs ([size-calibration.md](size-calibration.md)); a mis-size shifts the level by one step (not measured).

## Accepted losses

- Spec-aware escalation is back in 3.4.0, but only with `--spec`: a standalone run without it checks nothing against a spec.
- The ponytail lean pass is back when ponytail is enabled; without it only `simplify` covers reuse and simplification.
- No interactive pick-list of findings: every non-dismissed, non-spec finding is fixed, whatever its severity.
- A spec conflict that a `MODE: "fix"` rereview finds is reported as unresolved, not decided (no second decide round).
- CodeRabbit allowance: `coderabbit usage --agent` reports a review-allowance field (`includedReviews.remaining`, beside `includedReviews.limit`); a used-up allowance turns `coderabbit` off. Unknown or unparsable allowance counts as available, so a missed exhaustion costs one refused CLI call, which the job reports as `skipped`.
- ponytail detection reads the `enabledPlugins` settings scopes of the session cwd only (not its git root, no `--plugin-dir` plugins); a miss drops the ponytail job and shows as `ponytail-review no` in the `Environment:` line.
- Skills inside workflow agents: the inline skills worked live (2.1.332); the forked `code-review` returned no report in 2 of 6 schema'd jobs, so since 3.5.2 it runs without a schema (3.5.2 decision above). A failure shows as a Review-stage error or a `failed` simplify, never as a silent pass.
- A `code-review` job whose second answer is not `ok` stops the review, and build-task before Ship (3.5.2); the one re-dispatch bounds the risk, it does not remove it.
- More agent dispatches per review than 3.0.0 (simplify, one to three reviewers, the organizer, spec checkers, up to two fix and two rereview rounds), bounded by the 2-round cap and 8 findings per spec-check job.
- A branch target is reviewed by `code-review` against the repository's default branch, so a non-default base may widen its scope (docs, not run).
- `git add -A` commits every untracked, non-ignored file, as the task demands; the report lists the commits, so a stray file is visible.

## get-environment

- `mcp__taskflow__get-environment` (taskflow's mod, deferred, no input) answers `{jevApi, advisor, graphmind, ponytail, coderabbit}`; review-task prints it as the `Environment:` line and passes it to the script as `ENV`. No stage uses `jevApi` or `advisor` (YAGNI); decide keeps its own advisor detection.
- Sources: the tool list (`mcp__jev-api__request`, `advisor`, `mcp__graphmind__gm_search`, the names of the existing probes; the advisor in `$.tool.list()` is docs-level, as in [decide.md](decide.md)); ponytail from `enabledPlugins` (local, then project settings at the session cwd, then user settings; the first scope with a `ponytail@*` entry decides, the rule of universal-format's dprint check); coderabbit: a file named `coderabbit` on `PATH` or in `~/.local/bin`, `coderabbit auth status --agent` with `authenticated: true` (CodeRabbit's code-review skill docs), and the allowance below. Each probe is bounded by 4000 ms and fails to `false`; nothing is cached.
- CodeRabbit allowance: captured 2026-11-28 ([fixture](../../../../../taskflow/tests/fixtures/coderabbit-usage.json), coderabbit-usage.json, account identifiers redacted); the allowance field is `includedReviews.remaining` and `coderabbitAllowanceLeft` reads it (remaining <= 0, or used >= limit, means none left).

## Open findings of the 3.4.0 build (not fixed)

Found by the build's `code-review` pass (xhigh) and left open on purpose (code reading, 2026-11-28); work them off when the live check below has run.

- `taskflow:branch-reviewer` has no `Agent` tool (allowlist pinned by `CLAUDE.md` and a plugin-shape test). Narrowed in 3.5.2: the missing `Agent` tool was not the cause of the workflow failure (the failing run's job returned a silent skill result), and an Agent-tool dispatch of `branch-reviewer` (without that tool) returned the code-review report at level `medium` (live 2.1.332). Only level `max` (fan-out) is untested, so the finding stays open for `max`: add `Agent` only if a `max` run needs it and the read-only intent holds.
- A dirty working tree after the Review stage returns a bare `error` and drops the paid-for review results (design: never commit a reviewer's stray edits). Returning `reviews` and the raw findings with the error would keep them.
- `bounded` only stops waiting after 4000 ms; a probe still running (slow stat on a slow file system) can start `coderabbit auth status` out of frame, which prompts in default mode and is denied headless (hook-facts rule). Check a done flag before spawning, or pass a deadline.
- The `coderabbit auth status` and `usage` runs through `$.process.run` are not verified silent in default mode or in a dispatch-task background session; a denial turns `coderabbit` off without a message. The README's "no permission check" sentence is about the tool call, not these runs.
- `ponytail` is missed when it is enabled only in the primary checkout's `settings.local.json`: build-task runs review-task in an `EnterWorktree` worktree without that file (already an accepted loss above, with its cause).
- `--spec=<path>` is one whitespace-separated token: a path with a space is split and stops with `Invalid --spec "<first part>": no such file.`. build-task passes the scratchpad path unquoted.
- The simplify revert offered through decide can still conflict when fix commits were stacked on the simplify commit; the skill now runs `git revert --abort` and stops, the ordering is unchanged.
- Kept departures from the spec (decide `reversal-17c003b`, advisor, headless): the simplify job and the fixer are not retried after a null result (a retry after a job that committed would report `unchanged` and hide the commit from the spec check); the organize tree check ignores the paths a failed simplify left `dirty`; the CodeRabbit binary check accepts any non-directory (a symlinked install is not `file`); `Read` is in review-task's `allowed-tools`.

Minor findings of the design, spec and implement reviews (all non-blocking):

- The simplify reuse pass left the `get-environment` allowance parser (`environment.ts`, three regexes and a recursive walk) as it is; the single captured fixture pins one field (`includedReviews.remaining`), so about 50 lines guess at a wider schema. Candidate: read that one field, or drop the allowance probe (it costs a process spawn per call) and rely on the job's `skipped` path.
- `pluginEnabled` and `ponytailEnabled` repeat universal-format's `isDprintPluginEnabled`; a third copy should move into `@shared`.
- `binaryCandidates` plus a `fs.stat` fan-out over every `PATH` entry could be one `$.process.run(["coderabbit", ...])` if the engine's PATH has `~/.local/bin`; not checked.
- `environment.test.ts` builds its "exhausted" fixture with a generator that mirrors the production regexes; a second hand-edited fixture file would not drift with them.
- The stage script, `get-environment` and the review skill are documented in `taskflow/CLAUDE.md`, the README, `SKILL.md`, `workflows/review.md` and this page; counts such as "12 agents" are repeated by hand. A test that asserts the counts against the directory would replace the prose.
- Spec: the draft's `## Task` section is not carried over as its own section (content covered by Keypoints, Goal and the detailed design); a few headings were reworded, no decision changed.
- build-task `SKILL.md` step 4.3 has one overlong unwrapped line (cosmetic).

## Not verified

- The shipper's `node "<resolved bin path>"` call (3.5.1) has not run in a real Ship yet (docs and plugin-shape tests only); the first build-task run on 3.5.1 settles it.
- Live check not run in this change: `/taskflow:review-task --spec=<spec> main` on a scratch branch with a fix that contradicts the spec should show the four stages, a spec decide question, a `MODE: "fix"` re-entry after "Fix against the spec" and a report with the `Environment:` line. Record the result and the Claude Code version here when it is run.
- Answered by the 3.5.2 evidence: workflow agents run `simplify` and `ponytail:ponytail-review` inline and `code-review` as a forked skill; without a schema the forked skill returned its report in 10 of 10 jobs (0 failed), with a schema it failed in 2 of 6 jobs (live 2.1.332). The same 3.4.0 run still settles whether `$.tool.list()` lists `advisor` when the advisor is enabled (not run).
- The cause of the silent `code-review` result is inferred, not proven: with a schema 2 of 6 workflow jobs failed, in both the fork called the job's `StructuredOutput` tool; without a schema 0 of 10 failed; the schema is the likely cause, not a proven one (live 2.1.332).
- 3.5.2 checked live (2.1.332, 2026-11-28), not through `claude -p`: the built 3.5.2 `review-task-stages` script run by `Workflow({scriptPath})` with `MODE: "full"` on a scratch branch with one seeded bug (advisor flag read from the jev-api tool name) gave `code-review ok (6)`, Organize kept the seeded bug as the one fixable finding and Fix reverted it in one round; six parallel runs of the 3.5.2 job prompt at level `high` all answered `ok` with a parsable report and no fork tool list named `StructuredOutput`. Not run: the review-task skill around it on 3.5.2 (only the installed 3.5.0 skill ran), levels `xhigh`/`max`.
- Levels `xhigh` and `max` of `code-review` inside a workflow agent are not probed (not run).

## build-task writes `REVIEW_PATH` itself

- After review-task reports, build-task writes `review-<slug>.json` (`size`, `level`, `commits`, `summary`; since 3.4.0 the summary includes unresolved findings and the spec decisions) with the Write tool. The ship script and its pr-author stay unchanged, and Ship's fail-closed `test -s` check on the review result file still guards a missing file.
- review-task refuses a detached HEAD and the base branch, so it never commits onto `main`; it never pushes, build-task's Ship pushes the review commits.
