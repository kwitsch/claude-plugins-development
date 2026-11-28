# review-task: how taskflow reviews a branch

Why `review-task` reviews a branch with the bundled `simplify` and `code-review` skills inside a four-stage workflow script, how the size maps to the `code-review` level, how spec conflicts are decided, what `get-environment` detects, what was given up, and why build-task writes the review result file itself.

## Decision (2026-11-28, taskflow 3.4.0; headless build-task run, design settled by the workflow, not approved by the user)

- `review-task` ([SKILL.md](../../../../../taskflow/assets/skills/review-task/SKILL.md)) takes `--spec=<path>` and runs the workflow script `review-task-stages` ([script](../../../../../taskflow/assets/workflows/review-task-stages.workflow.js), [usage](../../../../../taskflow/assets/skills/review-task/workflows/review.md)) by name: Simplify (bundled `simplify`, one commit), Review (read-only jobs in parallel: `code-review <level>` always, `ponytail:ponytail-review` and `coderabbit review --agent` when `get-environment` reports them), Organize (dedupe, severity `critical`/`major`/`minor`/`trivial` or dismiss, and with a spec a check of every fix and of the simplify commit), Fix (fixer commit plus rereview, at most 2 rounds).
- Why a script: parallel review jobs, organize batches and a bounded fix/rereview loop written as SKILL.md prose would be fragile and would fill the main context with every finding. Workflow scripts cannot call skills or ask, so the skills run inside agent jobs, and the script returns the spec conflicts instead of asking.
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
- Skills inside workflow agents are not verified live (see Not verified); a failure shows as a Review-stage error or a `failed` simplify, never as a silent pass.
- More agent dispatches per review than 3.0.0 (simplify, one to three reviewers, the organizer, spec checkers, up to two fix and two rereview rounds), bounded by the 2-round cap and 8 findings per spec-check job.
- A branch target is reviewed by `code-review` against the repository's default branch, so a non-default base may widen its scope (docs, not run).
- `git add -A` commits every untracked, non-ignored file, as the task demands; the report lists the commits, so a stray file is visible.

## get-environment

- `mcp__taskflow__get-environment` (taskflow's mod, deferred, no input) answers `{jevApi, advisor, graphmind, ponytail, coderabbit}`; review-task prints it as the `Environment:` line and passes it to the script as `ENV`. No stage uses `jevApi` or `advisor` (YAGNI); decide keeps its own advisor detection.
- Sources: the tool list (`mcp__jev-api__request`, `advisor`, `mcp__graphmind__gm_search`, the names of the existing probes; the advisor in `$.tool.list()` is docs-level, as in [decide.md](decide.md)); ponytail from `enabledPlugins` (local, then project settings at the session cwd, then user settings; the first scope with a `ponytail@*` entry decides, the rule of universal-format's dprint check); coderabbit: a file named `coderabbit` on `PATH` or in `~/.local/bin`, `coderabbit auth status --agent` with `authenticated: true` (CodeRabbit's code-review skill docs), and the allowance below. Each probe is bounded by 4000 ms and fails to `false`; nothing is cached.
- CodeRabbit allowance: captured 2026-11-28 ([fixture](../../../../../taskflow/tests/fixtures/coderabbit-usage.json), coderabbit-usage.json, account identifiers redacted); the allowance field is `includedReviews.remaining` and `coderabbitAllowanceLeft` reads it (remaining <= 0, or used >= limit, means none left).

## Open findings of the 3.4.0 build (not fixed)

Found by the build's `code-review` pass (xhigh) and left open on purpose (code reading, 2026-11-28); work them off when the live check below has run.

- `taskflow:branch-reviewer` has no `Agent` tool (allowlist pinned by `CLAUDE.md` and a plugin-shape test). The bundled `code-review` may need it at level `max` (size XL); if its job fails, every review-task run ends in a Review-stage error. Settle with the live check, add `Agent` only if needed and the read-only intent still holds.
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
- The ship step of this build stopped at mergeability: the shipper ran `bin/ship-ensure-mergeable.mjs` with `bash`, but it is a Node file (live, taskflow 3.3.0 shipper, 2026-11-28; the PR was created, CI was not watched). Check the shipper's call before the next build-task run.

## Not verified

- Live check not run in this change: `/taskflow:review-task --spec=<spec> main` on a scratch branch with a fix that contradicts the spec should show the four stages, a spec decide question, a `MODE: "fix"` re-entry after "Fix against the spec" and a report with the `Environment:` line. Record the result and the Claude Code version here when it is run.
- The same run settles: (a) whether workflow agents can run `simplify`, `code-review` and `ponytail:ponytail-review` through the Skill tool (they may dispatch agents of their own); (b) whether `$.tool.list()` lists `advisor` when the advisor is enabled.

## build-task writes `REVIEW_PATH` itself

- After review-task reports, build-task writes `review-<slug>.json` (`size`, `level`, `commits`, `summary`; since 3.4.0 the summary includes unresolved findings and the spec decisions) with the Write tool. The ship script and its pr-author stay unchanged, and Ship's fail-closed `test -s` check on the review result file still guards a missing file.
- review-task refuses a detached HEAD and the base branch, so it never commits onto `main`; it never pushes, build-task's Ship pushes the review commits.
