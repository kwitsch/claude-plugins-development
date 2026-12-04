# Log

Append-only; newest entry last. One entry per ingest or lint pass (`grep '^## \[' log.md` lists them).

## [2026-11-15] ingest | First fill from the machine-local memory

Source: the 217 entries of the graphmind project memory and the 8 auto-memory files, written by sessions between 2026-10-31 and 2026-11-15, plus this day's work on universal-lint F40. Every entry was treated as a claim; nothing was copied unchecked.

- **Cross-plugin knowledge** went into the pages of this wiki: nine `facts/` pages, `decisions/repo-tooling.md`, three `methods/` pages, two `pitfalls/` pages. Facts keep the stamp of how they were established at the time (live, binary read, typings, docs); they were not re-verified in this pass, except where noted below.
- **Plugin-specific notes** were checked against each plugin's current code and documents and, where still true and not yet written down, added to that plugin's own files:
  - jev-api (45 notes): 18 already documented, 4 added (`jev-api/CLAUDE.md`, `hooks-source.md`, `http-mcp-server.md`), 2 outdated, 21 general.
  - jevfort (53): 17 already documented, 6 added (a "Standing user decisions" section in `jevfort/CLAUDE.md`; `effort-routing.md`, `cache-compact.md`, `register-hooks.md`), 8 outdated, 22 general.
  - universal-lint (54): 35 already documented, 2 added (`hook-design.md`), 11 outdated, 4 general, 2 left open.
  - dprint and inline-headroom (31): 12 already documented, 4 added (`dprint/CLAUDE.md`, dprint `mcp-server.md`, inline-headroom `register-hooks.md`), 4 outdated, 11 general.
- **Not filed:** personal preferences of the user and facts about one machine's environment (they stay in the machine-local memory); notes about the marketplace repository's own files; claims nobody could verify.
- **Re-verified live in this pass** (2.1.325, headless): the working directory a hook sees in a session started from a symlinked directory. The older note was right (the payload carries the real path), the rule `hook-file-safety.md` was wrong on that point and was corrected.
- **Corrected while filing:** `development/wiki/plugins/universal-lint/design/hook-design.md` said findings appear in transcripts as `hook_blocking_error` attachments; that holds for headless runs only.
- **Found and left open** (outside the scope of an ingest, reported to the user):
  - `jev-api`: `logOutage` passes `$.ui.log` a text that starts with the plugin name, which the engine adds as well; not verified live.
  - `development/wiki/plugins/universal-lint/README.md` says to move a finished task to the "Done" section of `TASKS.md`; `TASKS.md` closes tasks in place. The same file and the `TASKS.md` notes still say "F01-F39".
  - `inline-headroom`: README and `policy-dedup-elider.md` say a compaction empties the dedup corpus; the `session.compact` hook that does it is bypassed on 2.1.325.
  - `dprint/tests/mcp-format.test.ts` leaves one temp directory behind; dprint `skill-scripts.md` lists `README.md` under `paths:`, which matches nothing.
  - `development/wiki/plugins/jevfort/TASKS.md` cites a known limit that no longer exists.

## [2026-11-15] ingest | Memory files slimmed to constraints: root rules and universal-lint

Source: a measurement of on-demand memory loads in the transcripts of ten days and the user's decision of the same day (`decisions/repo-tooling.md`, "Memory files hold constraints only").

- **Moved into the wiki:** the rule `shell-port-pitfalls.md` as `pitfalls/porting-shell-to-node.md`; the protocol detail of `mcp-dual-era.md` as `facts/mcp-protocol-eras.md`; the explanations and evidence of `claude-code-hook-facts.md` into the four `facts/mods-engine-*.md` pages. The rules keep the constraints and link to the pages.
- **Paths narrowed:** `lint-config.md` (config files only), `src-typescript.md` (`.mts` files and the conversion skill), `hook-file-safety.md` (no tests), `mcp-dual-era.md` (no `hooks.json`). Build-script notes moved from `plugin-src.md` and `hooks-lib-bundle.md` to `development/CLAUDE.md`.
- **universal-lint:** its 13 hook rule files moved unchanged (frontmatter removed) to `development/wiki/plugins/universal-lint/design/`; the new rule `universal-lint/.claude/rules/lint-file.md` holds the constraints per area and names each design page. References in 28 markdown files were repointed.
- **Check:** `wiki-check.ts` now also fails on a dead relative link in any `CLAUDE.md` or rule file.
- **Left open:** comments in `universal-lint/src/` still name the design pages as `.claude/rules/<name>.md` (a comment-only source change would force a release); the other plugins' rule files are not slimmed yet.

## [2026-11-16] ingest | Plugin docs moved into the wiki

Source: user request. The `docs/` directories of dprint, inline-headroom, jev-api, jevfort and universal-lint (144 files) moved with `git mv` to `plugins/<plugin>/` (`docs/design/` became `design/`).

- **Repointed:** relative links and path references in the moved pages, the plugin `CLAUDE.md` files and rules, the root `CLAUDE.md`, the skills `perf-worklist`, `bughunt`, `live-verify` and `wiki`, `.coderabbit.yaml` and `plugin-docs-tasks.md` (`paths:` now `development/wiki/plugins/**`).
- **Check:** `wiki-check.ts` requires only each plugin's `README.md` in the index; its other pages are reached from it and need no `# Title` (task files start with frontmatter). Dead links in them still fail.
- **Decision reversed:** `decisions/repo-tooling.md` rejected a per-plugin folder in the wiki on 2026-11-15; the user asked for it on 2026-11-16.

## [2026-11-16] ingest | Plugin sections: own index.md each, one TASKS.md standard

Source: user request.

- **Index:** every plugin has a section `plugins/<plugin>/index.md` (the former `README.md` of dprint, jev-api, jevfort and universal-lint, now with a generated "Pages" list; new ones for inline-headroom, graphmind-helper and jev-solver). `plugins/index.md` links all of them, the root index links only `plugins/index.md`. `wiki-check.ts` enforces both levels and that every plugin of the repository has a section; the `scaffold-plugin` skill creates the section.
- **Task lists:** the four `TASKS.md` files were regenerated from the `tasks/` frontmatter into one format (sections Remaining, Done, Closed without code; one entry line with status tag and priority; the task title replaces the former free-text descriptions, which live in the task documents). Header prose, Dependencies and Notes were kept. `wiki-check.ts` compares each `TASKS.md` with the frontmatter. Format: `.claude/rules/plugin-docs-tasks.md`.

## [2026-11-16] ingest | Plugin sections: one layout, enforced

Source: user request after a structure review of `plugins/`.

- **Layout:** `index.md`, `TASKS.md` + `tasks/`, `evaluations/EVALUATION-<date>[-<topic>].md`, `design/`, `notes/` (rule `.claude/rules/plugin-docs-tasks.md`). Moved: all evaluations into `evaluations/` (jevfort `-2`, `-3`, `-F01`, `-F04` became `-worklist`, `-option-removal`, `-f01`, `-f04`; universal-lint `14b` became `-v0.16.1`), `HAIKU-CALIBRATION.md` and the two inline-headroom pages into `notes/` (lower case). Evaluation headings unified to Method, Results, Bug hunt, Live validation. The plugin `index.md` Pages lists were regenerated.
- **Check:** `wiki-check.ts` rejects other files in a section, requires the four evaluation headings, the task headings Status, Problem and Related, `## Pages` as the first section of an `index.md` and `## How to work a task` for a plugin with a task list.

## [2026-11-16] ingest | One "How to work a task" text; wiki CI workflow

Source: user request.

- **Text:** the five generic steps are one page, `plugins/how-to-work-a-task.md`; every plugin `index.md` with a task list holds only a link under `## How to work a task` (checked by `wiki-check.ts`). Plugin-specific steps of jev-api, jevfort and universal-lint moved to `## Task conventions` in their `index.md`.
- **CI:** `.github/workflows/wiki.yml` runs the wiki check on PRs that change `development/wiki/**` or the check script (pr.yml ignores `development/**`).

## [2026-11-16] lint | Skills that use the wiki follow the new layout

Checked every skill that reads or writes the wiki. Updated: `perf-worklist` (open tasks = section Remaining, TASKS.md entry format, evaluation sections and name, plugin `index.md` Pages, how-to-work-a-task, wiki-check in jobs and analysis), `live-verify` (evaluation path and sections), `bughunt` (where plugin-specific findings go, docs audit scope), `wiki` (plugin index updates, extended lint description), `scaffold-plugin` (section and template, earlier). No change needed: `convert-plugin-ts`, `split-hooks-lib`, `refactor-plugin`.

## [2026-11-17] ingest | rc-enhancement migrated into this repository

Source: user request (migration PR).

- **Section:** `plugins/rc-enhancement/` (index, design page `design/interaction-gate.md`: mechanism, loop guard, origin and the live check of the former plugin), linked from `plugins/index.md`.
- **Plugin:** `rc-enhancement/` 0.3.0 (sources in `src/hooks/`, tests through the built entries); the `SessionStart` rule text is a constant in `session-start.ts` because `plugin/` may hold no markdown beyond the README.

## [2026-11-17] ingest | rc-enhancement 0.4.0: Stop command hook replaces the mods gate

Source: user request (refactor), live probes on Claude Code 2.1.326.

- **Facts:** `classic.SessionStart` and `classic.UserPromptSubmit` are bypassed by `cc-plugin-sec-default` (bypass lists in `mods-engine-lifecycle.md` and `claude-code-hook-facts.md`); only a `prompt.submit` rewrite reaches a model from a mod. A `Stop` command hook is not touched by it: payload keys, block continues the turn in place, `stop_hook_active` on the next stop (`plugins/rc-enhancement/design/interaction-gate.md`).
- **Decision (user, 2026-11-17):** the gate becomes a `Stop` command hook, main session only; the SessionStart rule stays and answers JSON.
- **Plugin:** `rc-enhancement/` 0.4.0: two command hooks, no mods module.

## [2026-11-17] ingest | Rule for the package.json description

Source: user decision (rc-enhancement 0.4.0).

- **Rule:** `.claude/rules/plugin-description.md` (loads with `*/package.json`): the description is one short end-user sentence on what the plugin gives, without implementation, configuration or requirements; applies to every plugin from its next change, no mass rewrite.

## [2026-11-17] ingest | $.mcp respawn, failed-start cache, env after launch (jev-api 0.6.0)

Source: live probe plugin on Claude Code 2.1.326 (throwaway, scratchpad), user decision to drop the `config` tool.

- **Facts:** `development/wiki/facts/mods-engine-io.md` (`## $.mcp`): a killed stdio server is respawned by the next `$.mcp.call`; a server exiting at start is cached as failed for 15 min across sessions; a settings `env` written mid-session reaches neither `$.env.get` nor a respawned server.
- **Decision:** `development/wiki/plugins/jev-api/tasks/F22-http-through-mcp-server.md` (Constraints, superseded 2026-11-17).

## [2026-11-17] ingest | dprint MCP tools audit: hook-only and hidden

Source: audit of the server and `hooks.json`, live check on Claude Code 2.1.326 (user request).

- **Page:** `development/wiki/plugins/dprint/notes/hook-only-tools-audit.md`: all nine tools are used by hooks only and carry `ui.visibility: ["app"]`; hooks still call them, the model finds and calls none. No code change.

## [2026-11-17] ingest | universal-format 0.19.0: migrated into this repository

Source: migration PR (user decisions of 2026-11-17), the 27 KB `src/universal-format-mcp/CLAUDE.md` and the plugin `CLAUDE.md` of kwitsch/claude-plugins, live probes on Claude Code 2.1.326.

- **Decision:** `development/wiki/decisions/repo-tooling.md`, "Vendored third-party bundles": `plugin/**/vendor/*.mjs` and `pluginBuild.assets`, rolldown, what was rejected. Constraint in `.claude/rules/plugin-build-output.md` and the root `CLAUDE.md`.
- **Section:** `plugins/universal-format/` (index, eight design pages, `notes/migration.md` with the test counts and the live check), linked from `plugins/index.md`. The constraints are in `universal-format/CLAUDE.md` and `universal-format/.claude/rules/` (`hooks-and-server.md`, `vendor-build.md`, `skill-driver.md`, `tests.md`).
- **Facts (live 2.1.326):** the hook payload `cwd` and the `${cwd}` placeholder of an `mcp_tool` hook are the worktree after `EnterWorktree`, without a `CwdChanged` event (`design/scope-and-base.md`); an `mcp_tool` `input` template substitutes text, an absent field becomes `""` and a boolean its string form (`design/hook-design.md`).
- **Measured:** start and format times of the code-split bundle against the former single file (`design/vendor-build.md`).

## [2026-11-18] ingest | jevfort 0.13.0: per-step effort (`stepEffort`)

Source: the `stepEffort` change (user decisions: no call without Jev, delta since the last effort answer, session-effort fallback).

- **Page:** `development/wiki/plugins/jevfort/design/step-effort.md`: why only Opus/Sonnet, the fallback order, why the question is asked only right before a model call and the delta runs from Jev's last answer, latency, rejected alternatives. Constraint in `jevfort/.claude/rules/effort-routing.md`, pointers in `jevfort/CLAUDE.md` and `jevfort/.claude/rules/register-hooks.md`.

## [2026-11-18] ingest | jevfort 0.13.1: step question calibration

Source: live smoke of 0.13.0 and fixed-delta scoring through jev-api.

- **Page:** `development/wiki/plugins/jevfort/design/step-effort.md`, section "Calibration of the question (0.13.1)": hard deltas scored under the low cut with the 0.13.0 text, above it with the new text.

## [2026-11-18] ingest | jevfort 0.13.1: step cuts and Jev outage

Source: `scripts/step-calibrate.mts` run (32 deltas x 5) and a user decision.

- **Page:** `development/wiki/plugins/jevfort/design/step-effort.md`: "Step cuts (0.13.1)" (calibration table, limits) and the fallback order (a failed Jev request turns the step scoring off for the turn, session effort).

## [2026-11-18] ingest | jev-solver removed

Source: user request.

- **Removed:** the `jev-solver` plugin (`jev-solver/`, its wiki section, the lockfile entry, the index line); the F21 task no longer names it as a sender. Historic mentions in `EVALUATION-2026-11-14-f01.md` stay. The synced copy in kwitsch/claude-plugins is removed in its own PR.

## [2026-11-18] ingest | jev-api 0.7.0 request only, jevfort 0.14.0 without estimate_effort

Source: user request.

- **Changed:** jev-api registers one tool, `mcp__jev-api__request` (the former `batch`, error prefix `request:`); the single-question tools `noul`, `choice` and `score` are removed (they stay question types). jevfort 0.14.0 registers no tool (`estimate_effort` removed) and asks Jev through `request`; its effort rule is tested through step 0 (`effortOf` in `jevfort/tests/support/kit.ts`). Current-facing pages (`plugins/index.md`, both plugin indexes, open tasks, `design/step-effort.md`, `notes/haiku-calibration.md`) name `request`; historic mentions of `batch` and `estimate_effort` stay.
- **Outside this repository:** taskflow 2.1.1 (kwitsch/claude-plugins `plugins/taskflow`: `agents/ci-monitor.md`, `skills/build-task/SKILL.md`, `workflows/build-task-plan.workflow.js`, `workflows/build-task-ship.workflow.js`, `test/taskflow/test.bats`) still names the removed `mcp__jev-api__choice` and `mcp__jev-api__score`: its Jev hints switch off silently until it asks `request` (a probe `ToolSearch select:mcp__jev-api__score` finds no tool, so its `JEV_AVAILABLE` is false). Found in the review of this branch, not fixed here; release a taskflow update with or before jev-api 0.7.0.
- **Tests:** jev-api 425 -> 405 tests and jevfort 387 -> 380 on the branch (the per-tool loops collapse, the live smoke block 4 -> 1, the `estimate_effort` tool tests are gone). Mutation probes on the built `plugin/` (delete one guard, run the tests, compare with `git show main:<plugin>/plugin/hooks/lib.mjs`) found guards that the rewrite left without a test: in jev-api the stale-attempt guard of `registerOne` and the `st.pending` check of `ensureTools`; in jevfort the `readBetweenTurns` marker of a subagent's out-of-turn env read, askJev's refused-clock `catch`, `jevMissing`'s later listing change and its `jevState` guard, the answer check behind the effort-fixture A1 and `missingJevTools` in the negative step rows. The review added a test for each (and one for the edge of the new clock-step guard) and made `calls()` of the jevfort kit count requests at an unlisted tool: jev-api 409 tests (408 run, the live smoke skipped), jevfort 382.

## [2026-11-19] ingest | cc-knowledge 2.2.0: migrated into this repository

Source: migration task (decisions listed in the PR body), the plugin `CLAUDE.md` files and bats suite of kwitsch/claude-plugins, a live check on Claude Code 2.1.328.

- **Section:** `plugins/cc-knowledge/` (index, four design pages, `notes/migration.md` with the test counts, the dropped cases and the live check), linked from `plugins/index.md`. The constraints are in `cc-knowledge/CLAUDE.md` and `cc-knowledge/.claude/rules/` (`references.md`, `skills-and-agents.md`, `lsp-audit.md`, `repository-audit.md`, `hook.md`, `tests.md`).
- **Skills:** `update-cc-references`, `dispatch-cc-references-update` and the agent `cc-reference-validator` are project-level here now (`design/maintenance-tooling.md`); listed in the index under Skills.
- **Fact:** the claude-engine-vitest kit did not match an array leaf in a matcher (`{ tool: ["Agent", "Task"] }`), so a hook with such a matcher never ran in a test; the kit now treats it as any-of (`facts/test-kit-vs-engine.md`).
- **Live (2.1.328):** an Agent call for `claude-code-guide` ran as `cc-knowledge:claude-code-expert` (`design/reroute-hook.md`).

## [2026-11-19] ingest | scratchpad paths: relative scratchpad_dir

- **Decision:** a relative `scratchpad_dir` means "no scratchpad" in all three plugins (dprint and universal-lint now guard with `path.isAbsolute` like universal-format); the lexical test stays, a symlinked spelling is not matched (`plugins/universal-format/design/scope-and-base.md`).

## [2026-11-19] ingest | shared source layer for plugins

- **Decision:** duplicates across plugins analysed; build-time shared source (`development/shared/` compiled into `plugin/shared/`) chosen by the user, plan only, nothing implemented (`decisions/shared-source-layer.md`).
- **Step 1 built:** `@shared/<name>.js` imports are compiled to `plugin/shared/` by `build-plugin.ts`, with no `pluginBuild.shared` list (imports decide); tests in the new `build-scripts` package; all existing plugins rebuild unchanged.
- **Step 2 built:** `development/shared/src/scope.ts` (path exclusions, `realish`, `outside`, `walkToRoot`) replaces the copies in dprint 0.14.2 and universal-format 0.19.2; tests in the new `shared-code` package; the build guard for `bundleHooksLib` plugins now covers `hooks/` only (dprint imports from `mcp/`). universal-lint left for later.
- **Scripts to `.ts`:** the five plugin dev scripts (`dprint/scripts/hooks`, `jevfort/scripts/step-calibrate`, `universal-format/scripts/vendor` and `vendor-entry`, `universal-lint/scripts/perf`) are `.ts` now and every reference follows; `vitest.config.mts` stays (renaming it edits the `test` script in every plugin's `package.json`, i.e. a bump for all). Left on purpose: the comment in `jevfort/src/hooks/policy.ts` still says `step-calibrate.mts` (a comment-only change of `src/` would force a jevfort release; fix it with the next source change). `graphmind-helper` and `inline-headroom` still hold `.mts` sources and tests until their first change (rule `src-typescript.md`).
- **Step 3 built:** `development/shared/src/mcp-core.ts` (`serveMcp`, `readManifestVersion`, `ToolDef`) is the dual-era loop of dprint's and universal-format's MCP servers; jev-api not moved; the loop has its own fixture-server tests, mutation check on scratch copies 25/25 killed (four survivors of the first run got tests).
- **Step 5 built:** the manifest tests of dprint, jevfort, universal-lint, universal-format and jev-api are one central test in `development/scripts/tests/plugin-manifest.test.ts` (all plugins, no pinned values).
- **universal-lint 0.17.2:** uses `@shared/scope.js` (walkToRoot, isExcludedPath, realish, outside); import cost measured at +0.3 to 0.6 ms of a 34 to 38 ms start; `realish` is native now (same results, half the time on ext4).
- **Step 4 dropped:** nothing left to share as types after step 3 (`RequestId`, `ToolDef` live in `mcp-core.ts`); the three `HookResult` types differ on purpose (`decisions/shared-source-layer.md`).

## [2026-11-20] ingest | inline-headroom removed

Source: user request. The plugin directory and its wiki section are gone; its Claude Code verification note moved to `facts/mods-engine-verification.md` (jevfort's rules cite it), the linux-token-efficiency concepts note was dropped. References in `convert-plugin-ts`, `repo-tooling.md`, `mods-engine-tools.md`, `plugins/index.md` and `pnpm-lock.yaml` updated.

## [2026-11-20] ingest | graphmind-helper 0.2.2: .ts, lib bundle with @shared, tests through the entry

- **Conversion:** graphmind-helper's sources and tests are `.ts`; the first build after the rename was byte-identical.
- **Bundle:** `terms.ts` ships inside a compressed `plugin/hooks/lib.mjs`; hooks output before 13828 B (register.mjs 8578 + terms.mjs 5250) -> after 13055 B (register.mjs 8549 + lib.mjs 4506), plus `plugin/shared/graphmind-paths.mjs` 210 B.
- **Build guard relaxed:** in a `bundleHooksLib` plugin a helper bundled into `lib.mjs` may import `@shared/<name>.js`; the entry and `hooks/` subfolder modules stay refused (`decisions/shared-source-layer.md`). `binaryDirs` moved to `development/shared/src/graphmind-paths.ts`, the first shared module a function-hooks plugin imports.
- **Tests:** through `plugin/hooks/register.mjs` via `tests/support/kit.ts`; graphmind-helper 57 -> 86 tests; wall-clock assertions and the custom-budget `fit` edge dropped (`plugins/graphmind-helper/design/decisions.md`).
- **Live:** not run in this change (needs the user's credentials; the command is in the PR body). The docs say "not checked live".

## [2026-11-20] ingest | tsdown plugin build standard, graphmind-helper 0.2.3

Source: user decision 2026-11-20 (the five requirements are in `decisions/tsdown-plugin-build.md`).

- **Standard:** `development/tsdown/index.ts` (`pluginConfig`, workspace package `plugin-build`, tsdown pinned at 0.23.7); rule `.claude/rules/tsdown-build.md`; decision page with the minify matrix. The old `build-plugin.ts` path is unchanged for the seven other plugins; only the layout allowlist gained `hooks/*.js`.
- **Reference:** graphmind-helper 0.2.3 ships `plugin/hooks/register.js` (11201 B, compressed, unmangled) and `plugin/bin/mcp.mjs` (2201 B), without `lib.mjs` and `plugin/shared/`; tests 86 -> 86.
- **Docs and skills:** the old-build rules carry a scope line; skill `split-hooks-lib` deleted, `scaffold-plugin` generates the tsdown layout.
- **Live:** the `.js` module and the MCP wrapper loaded (live 2.1.329); the module's own output was not observable because the setup-hooks dedupe applies on this machine. Details in `plugins/graphmind-helper/evaluations/EVALUATION-2026-11-20-tsdown.md`; the load of a `.js` hooks module is filed in `facts/mods-engine-verification.md`.

## [2026-11-20] ingest | test layers: unit tests on src, integration tests on the built plugin

Source: user decision 2026-11-20 (task spec), PR stacked on `feature/tsdown-plugin-build`.

- **Decision page:** `decisions/test-layers.md` (two layers, `@shared` vitest alias, typed `claude-tests/`, local-only `test:plugin`, rejected options A-D, CI follow-up); indexed under Decisions.
- **Facts:** `facts/test-kit-vs-engine.md`, Official kit section: exports of `claude-code/testing`, runs without credentials, skips symlinks, the stubs and events graphmind-helper's `claude-tests/` use, `scripts/plugin-test.ts` as the run and compare recipe.
- **Rules and docs:** `hook-tests.md` (two layers replace "test only through the entry"), `tsdown-build.md`, `plugin-src.md`, `lint-config.md`, `ci.md`, `hook-caches-and-tests.md` (paths); root and `development/` `CLAUDE.md`, the kit README, skills `convert-plugin-ts` and `scaffold-plugin`.
- **Reference:** graphmind-helper 0.2.4: unit tests on `src/` 86 -> 87, `claude-tests/` 1 -> 6, no test-only re-export in `src/bin/mcp.ts`.

## [2026-11-20] ingest | all plugins on the tsdown build, old build removed

- Decision pages: `decisions/tsdown-plugin-build.md` (migration finished, vendor option, multi-event command hooks, inlined-module pitfall, skills-only plugins, measured `$1` check and `test:plugin` counts); `decisions/shared-source-layer.md` and `decisions/repo-tooling.md` (old-build mechanics replaced by the tsdown facts).
- Rules and docs: `tsdown-build.md` (rewritten to the single standard), `plugin-build-output.md`, `hook-tests.md`, `lint-config.md`, `mcp-dual-era.md`, `claude-code-hook-facts.md`; root and `development/` `CLAUDE.md`; skills `scaffold-plugin`, `bughunt`, `perf-worklist`; `facts/test-kit-vs-engine.md`, `plugins/graphmind-helper/design/decisions.md`, `index.md`.

## [2026-11-20] ingest | $.model.complete: no structured output, classify, system cache

- `facts/mods-engine-io.md` (`$.model.complete`): unknown request fields such as a JSON schema are ignored without an error; `$.model.classify(text, labels)` returns a label only and was not more accurate than `choice` through `complete`; `system` blocks with `cache: true` cache from a length of about 2,400 tokens, not at 320; the debug log redacts token counts.

## [2026-11-22] ingest | graphmind-helper builds with the published preset

- New page `plugins/graphmind-helper/design/preset-migration.md` (setup, token handling under pnpm 11, output comparison, what the other plugins can rely on); `design/decisions.md` names the new wrapper path; plugin `CLAUDE.md` and `.claude/rules/mcp-wrapper.md` follow the templates; root rule `tsdown-build.md` notes the two builds.

## [2026-11-24] ingest | all plugins build with the published preset

- `decisions/tsdown-plugin-build.md` gains the section on the preset (reasons for 0.2.0, universal-format on 0.3.0 after preset issue #11, assets/ and templates, `manifest: claudePlugin`, flattened cc-knowledge skill scripts, command hooks as `node` + `args`, rejected alternatives); `repo-tooling.md`, `shared-source-layer.md`, universal-format `design/vendor-build.md`, graphmind-helper `design/preset-migration.md` and cc-knowledge `design/maintenance-tooling.md` follow; `facts/claude-code-command-hooks.md` records the live check of the `args` form (2.1.331). `development/tsdown` and `plugin-manifest.ts` are deleted. Source: PR #137, session.

## [2026-11-24] ingest | taskflow migrated into this repository

- New plugin section `plugins/taskflow/`: `index.md`, `notes/migration.md` (base commit, version 2.2.1, the Node port of the merge script and its kept jq quirk, the layout outcome with the 15 `pluginBuild.assets` entries, test counts 137 -> 138 and the four dropped cases), `design/workflows.md` and `design/dispatch-task.md` (the reasons moved out of the old nested `CLAUDE.md` files); `plugins/index.md` lists the section.
- Plugin docs: `taskflow/CLAUDE.md` and the rules `taskflow/.claude/rules/workflows.md`, `dispatch-task.md`, `skill-md.md` (constraints only). Root `.oxlintrc.json` ignores `**/*.workflow.js`. Source: kwitsch/claude-plugins `plugins/taskflow` at `1404384`, session.

## [2026-11-25] ingest | build output no longer committed, release needs inputs and version

- `decisions/tsdown-plugin-build.md` gains the section "Build output not committed" (the four `ships.sh` states and the build inputs with their reasons, the Dependabot and shared-source rules, what is not detected, reasons, rejected alternatives, the reproducibility check against `origin/main`); `repo-tooling.md`, `shared-source-layer.md`, `test-layers.md`, universal-format `design/vendor-build.md` and cc-knowledge `design/maintenance-tooling.md` follow.
- Rules and docs: root `CLAUDE.md`, `development/CLAUDE.md`, `.claude/rules/ci.md`, `tsdown-build.md`, `plugin-build-output.md`, `claude-code-hook-facts.md`, the skills `update-cc-references` and `refactor-plugin`, universal-format's and universal-lint's rules and test comments. `.github/scripts/check-plugin-fresh.sh` is deleted; new test `development/scripts/tests/ships.test.ts`. Source: branch `feature/untrack-plugin-build-output`, session.

## [2026-11-25] ingest | review fixes: version bump ships earlier inputs, shared source selects consumers

- `decisions/tsdown-plugin-build.md` "Build output not committed": a version bump also counts the inputs changed since the previous release tag (Dependabot merges ship with the next bump); a `development/shared/src/` change selects every `@shared` plugin (`changed-plugins.sh`) and CI demands each bump, so `paths-ignore: development/**` left pr.yml, release.yml and dependabot-automerge.yml; only the `build` script of `package.json` counts as an input; the build-input list has one home ([ci.md](../../.claude/rules/ci.md)). `ships-notice.sh` words the annotations for both workflows. Decisions revised on the review findings by the user (2026-11-25): q1 stays, q2 (shared source) changed. Source: PR 140 review escalations, session.

## [2026-11-25] ingest | taskflow scribes write pipeline files with the Write tool

- `plugins/taskflow/design/workflows.md` "Result files": scribes and pr-author write with the Write tool (scratchpad is outside the checkout and skipped by the formatter hooks), the one retry is the same Write call, no Bash write path (user decision, 2026-11-25); size rules unchanged. `plugins/taskflow/index.md` lists the topic. `pitfalls/worktree-and-auto-mode-sessions.md`: the isolation guard refuses a heredoc whose body has a line starting with `{`, `[` or `}` (trigger inferred, not documented), and scratchpad files are not rewritten by dprint or universal-format. Source: this task (branch `feature/scribe-write-tool`), session 15a309d4.

## [2026-11-26] ingest | dprint hook input types from claude-code-hook-types

- New `plugins/dprint/design/hook-input-types.md`: dprint 0.14.5 generates `src/mcp/hook-inputs.d.ts` with `claude-code-hook-types` 0.1.1 (`build`, `lint --check`) instead of `scripts/hooks.ts` (deleted with `tests/hooks-script.test.ts`); preset 0.4.1 for dprint (0.2.0 copies `hookTypes` into `hooks.json`); deep-optional `HookInput<K>` because `mcp-core.ts` passes unvalidated arguments; the dropped placeholder validator, the two runtime outcomes of a bad placeholder and the per-event field table. `facts/build-lint-and-format-tools.md` gains the CLI and preset facts; `decisions/tsdown-plugin-build.md` and `plugins/dprint/notes/hook-only-tools-audit.md` follow.
- Rules and docs: `dprint/.claude/rules/hook-inputs.md`, `mcp-server.md`, `dprint/CLAUDE.md`, root `CLAUDE.md`, `.claude/rules/tsdown-build.md`, `claude-code-tool-hook-facts.md`; `dprint.json` and `.gitattributes` fixed from `.d.mts` to `.d.ts`. Source: branch `feature/hook-types-cli`, session.

## [2026-11-26] ingest | dprint notice hook without classic.CwdChanged

- `facts/mods-engine-lifecycle.md` "Order of hooks": `classic.CwdChanged` added to the skip list with its notice text (user-reported, not reproduced on an unmanaged run, live 2.1.332); a user-tier `tool.call` `{ tool: "Bash" }` hook runs and `$.session.cwd()` after `next` follows a Bash `cd` (live 2.1.332, unmanaged); the managed policy for that path and the hooks.json `CwdChanged` handlers are recorded as not verified. `.claude/rules/claude-code-hook-facts.md` skip line and `dprint/.claude/rules/notice-hook.md` follow. dprint 0.14.6 hooks `tool.call` for `Bash` instead of `classic.CwdChanged`. Source: branch `feature/dprint-no-classic-cwdchanged`, live run with `claude -p --plugin-dir` on a copy logging `$.session.cwd()`.

## [2026-11-26] ingest | universal-lint: mod plus MCP server, probe results

- New `plugins/universal-lint/evaluations/EVALUATION-2026-11-26-mod-server.md`: live probe on 2.1.332 (managed machine bypasses every `classic.*` hook of a user-tier mod; `tool.call` and `turn.complete` carry `agentId`; `$.mcp.call` takes the server string; hook calls carry no tasks extension), transcript mining of 112 universal-lint reports (all idle wakes came from subagent edits or FileChanged) and `tsc` cold versus warm (a watcher gives no gain). No decision taken; the 2026-11-06 decision stands until the user reverses it.

## [2026-11-26] ingest | universal-lint 0.18.0: mod plus MCP server, design and engine facts

- Decision of 2026-11-26 (user, after the third probe round): one stdio MCP server per session, a function-hooks mod for Write/Edit and the idle wake, `mcp_tool` hooks for FileChanged, Stop, SubagentStop and UserPromptSubmit, a command hook only for the watch list. `design/hook-design.md` "Surface" records it with the rejected alternatives B to F and residuals R1, R2, R4; the 2026-11-06 decision is kept as "Earlier state".
- Engine facts F-P1 to F-P8 (live 2.1.332, managed) filed in `facts/mods-engine-tools.md`, `mods-engine-session.md`, `mods-engine-lifecycle.md`, `mods-engine-io.md`, `claude-code-command-hooks.md`, each stamped `(live 2.1.332)`. Corrected with the same probe: `mods-engine-tools.md` (a `tool.check` deny never ran under the managed policy), `mods-engine-lifecycle.md` and `.claude/rules/claude-code-hook-facts.md` (an out-of-frame `$.mcp.call` ran without a dialog), `mods-engine-io.md` (`$.mcp.connect` answers `{ isConnected, server }`).
- Rules and memory: `universal-lint/.claude/rules/lint-file.md` (hook contract, who gets a finding, scope), `tests.md`, `skill-driver.md`, `universal-lint/CLAUDE.md`, `.claude/rules/mcp-dual-era.md`, `.claude/rules/tsdown-build.md`.
- Design pages: `hook-design.md`, `settle-window.md` (delivery matrix, R1, R3), `file-detection.md` (in-memory slot cap and lock, worktree scope base, R2, R12), `npx-and-local-bin.md` (probe memo in memory, R10); `plugins/universal-lint/index.md` updated.
- Not done here: the evaluation page of the run (`EVALUATION-<date>-v0.18.0.md`, Task 14); `decisions/tsdown-plugin-build.md` and `decisions/shared-source-layer.md` still name `lint-file.ts` in their history sections.

## [2026-11-26] ingest | universal-lint 0.18.0 evaluation (live checks under the managed policy)

- New `plugins/universal-lint/evaluations/EVALUATION-2026-11-26-v0.18.0.md`: local gate (tests 429 -> 513), the required live cases L3, L4, L6, L7 (a)/(b), L7c, L8, L10 (headless and tmux) and L11 (session at the project root and inside a worktree), plus L2, L5, L7b, L9, L12, all passed on Claude Code 2.1.332 (managed) with ruff 0.17.6 as the real linter; what was not run. `plugins/universal-lint/index.md` lists it. The root `index.md` is unchanged (plugin pages are listed only in the plugin index). Source: branch `feature/universal-lint-mod-server`, live runs in throwaway repositories.

## [2026-11-27] ingest | universal-lint 0.18.0 code review: defects found and fixed in the branch

- A maximum-effort review of `feature/universal-lint-mod-server` (six finders, every candidate verified, one sweep) found, and the branch now fixes: the mod digested the model's Write text instead of what landed after a PreToolUse rewrite, so a Write rewritten by universal-format got a second lint from its own FileChanged echo (`facts/mods-engine-tools.md`: the event carries the model's input, `result.content` what landed, live 2.1.332); the mod kept one key for all session ids and overlapping first calls lost a lint (`plugins/universal-lint/design/hook-design.md` "Session key"); `spawnGroup` could stay pending behind a pipe holder outside the process group and leak a FileChanged slot, a project-check lock and an awaited `file_edited` (`SETTLE_GRACE_MS`); stdin EOF orphaned the linter groups of awaited runs (`exit` listener in `installSignalHandler`); the outbox cut reports whose journal records were already claimed (`design/settle-window.md` delivery); `truncate` could leave a lone surrogate; the shared stdin line splitter was quadratic for multi-MB messages (`development/shared/src/mcp-core.ts`: V8 flattens a concatenated string on every `indexOf`, so a scan offset does not help, keep the parts and join once per line, measured 2026-11-27); a FileChanged burst forked every `git status` at once (`GIT_GATE_MAX`, `design/file-detection.md`); journal names sorted by the wall clock first. The design pages, `universal-lint/.claude/rules/lint-file.md` and `tests.md` follow.
- Not fixed here: a wake prompt without findings when another carrier drained the report between `next_report` `ready` and the prompt (a fix needs a UserPromptSubmit block decision, not verified); the A->B->A rows of `universal-lint/tests/settle-process.test.ts` use fixed linter delays (a flake on a loaded machine, unchanged from main).

## [2026-11-27] ingest | taskflow size step: choice question and probability threshold 0.5 (calibration against System One)

- New `plugins/taskflow/design/size-calibration.md`: 80 labelled tasks (48 tuning, 32 held-out), about 14 prompt variants against the real endpoint (measured 2026-11-27). The size step moved from a `score` question at `confidence >= 0.6` (11% accepted) to a `choice` question with four worked descriptions at `probabilities[choice] >= 0.5` (91% accepted, 85% exact); System One is deterministic for a fixed request, a `choice` answer's `confidence` is lower than its probability, a score's `confidence` is a spread measure. Scripts: `taskflow/scripts/size-calibration-*.ts`. Not measured: the Haiku fallback with this prompt, the planner and ci-monitor hints.

- Haiku fallback measured with the same corpus (`size-calibration-haiku.ts`, `claude -p` stand-in): the shared choice question and threshold 0.5 hold (96% accepted, 79% exact, no undersizing); a choice-specific `HAIKU_SYSTEM` sentence gave no reliable gain and was not shipped. No jev-api change.

- taskflow 2.4.0 ships the size step as the mod tool `size-task` (jev-api first, then a plain Opus call; a plain model with the descriptions measured 81% Haiku, 84% Sonnet, 85% Opus exact on the 80 tasks); live-verified both paths on 2.1.332.

## [2026-11-27] ingest | taskflow 3.0.0: review-task replaces the review engine

- New `plugins/taskflow/design/review-task.md`: why the `review-task` skill runs the bundled `simplify` and `code-review --fix` instead of taskflow's own review engine (deleted: the `changes-audit` skill, the `changes-review` and `build-task-review` workflows, `review.md`, three review agents), the size → level mapping and why XL reaches `max`, the accepted losses (spec escalation, lean pass, pick-list) and why build-task writes `REVIEW_PATH` itself. `plugins/taskflow/design/workflows.md` drops the engine-copy and lean-review reasons (12 shipped asset files now); `plugins/taskflow/index.md` and `plugins/index.md` follow. Source: approved spec, branch `feature/review-task-skill`.

## [2026-11-28] ingest | taskflow 3.1.0: decide skill and --headless

- New `plugins/taskflow/design/decide.md`: why every build-task and review-task decision goes through the `decide` skill, why headless asks the advisor tool first and the `decider` agent (opus) second, why there is no `AskUserQuestion` fallback in headless, the bare-"No" stop and the 3-resume cap, and what is not verified live (advisor detection, `effort` honoured). `plugins/taskflow/index.md` lists it. Source: approved spec, branch `feature/decide-skill-headless`.

## [2026-11-28] ingest | statusbar: StatusLine site, live usage and timer checks

- New `facts/mods-engine-status-line.md` (live checks L1-L4 of the statusbar probe: StatusLine site and `props.text`, `rateLimits` freshness after a turn ended, `$.fs` from a timer callback, `session.measure`) and `plugins/statusbar/design/drawing-the-status-line.md` (user decisions, rejected alternatives, residuals, outcomes). Source: approved spec, branch `feature/statusbar-plugin`.

## [2026-11-28] ingest | dprint 0.15.0: on-disk formatting skips files git operations wrote

- New `plugins/dprint/tasks/F30-skip-git-operation-changes.md`: `formatOnDisk` waits (up to 5 s) for `index.lock` in the file's git dir before its `git status`, and skips unmerged and staged-only files while `MERGE_HEAD`, `rebase-merge` or `rebase-apply` exists there; why the lock wait has its own budget instead of F41's shared deadline, why it sits inside the slot, why no Bash-command detection and no `rev-parse` spawn. `TASKS.md`, `dprint/.claude/rules/mcp-server.md` and the README follow. Source: approved spec, branch `feature/dprint-skip-git-external-changes`.

## [2026-11-28] ingest | universal-format: git-operation exemption holds by construction, hook statusMessage

- `plugins/universal-format/design/hook-design.md` gains `## Changes made by git operations` (the git-operation exemption holds by construction); the hook gets a `statusMessage` (universal-format 0.19.8). Source: approved spec, branch `feature/universal-format-git-skip-status`.

## [2026-11-28] ingest | spec-task and plan-task skills

- New `plugins/taskflow/design/spec-and-plan-skills.md`: why build-task's spec and plan steps became the internal `spec-task` and `plan-task` skills (taskflow 3.2.0), the resumable scripts (`USER_INPUT`, `user_input_required` with `conflict` / `rounds_exhausted`), why every decision is re-sent on each resume, the output-path derivation, the headless cap of 3, and the unverified three-level Skill nesting. `design/workflows.md`, `design/decide.md` and `plugins/taskflow/index.md` were updated. Source: approved spec, branch `feature/spec-plan-skills-from-build-task`.

## [2026-11-28] ingest | design-task skill

- New `plugins/taskflow/design/design-task.md`: why build-task's explore, size, design and intent steps became the internal `design-task` skill (taskflow 3.3.0) over one merged `build-task-design` script (Scout → Explore → Scribe → Size → Design), `blocked` returns with decide-ready questions instead of errors, the routing (re-explore re-runs the workflow, every other answer starts only the designer through the Agent tool; USER DECISION), the headless cap of 3 re-runs, rejected alternatives A-D and what is not verified live. `design/workflows.md`, `design/decide.md`, `design/spec-and-plan-skills.md`, `design/review-task.md`, `design/size-calibration.md`, `plugins/taskflow/index.md` and `plugins/index.md` were updated. Source: approved spec, branch `feature/design-task-skill`.

## [2026-11-28] ingest | taskflow 3.4.0: review-task stage workflow and get-environment

- `plugins/taskflow/design/review-task.md` rewritten: the four-stage `review-task-stages` script and why (the 3.0.0 "SKILL.md only" choice and its rejected option D are superseded), alternatives A-C, spec decisions through `decide`, the `get-environment` detection sources and the captured `coderabbit usage --agent` shape, the rewritten accepted losses and the live check that is still open. `design/decide.md` names review-task's own decision point; `plugins/taskflow/index.md` updated. Source: headless build-task spec, branch `feature/review-task-spec-workflow`.

## [2026-11-28] ingest | taskflow 3.4.0: open review findings and minor findings

- `plugins/taskflow/design/review-task.md`: new section "Open findings of the 3.4.0 build (not fixed)" with the findings the build's code-review left open (branch-reviewer without `Agent`, dirty-tree abort, out-of-frame probes, CodeRabbit CLI permission behaviour, `--spec` paths with spaces, revert ordering), the kept departures from the spec (decide `reversal-17c003b`), the minor design, spec and implement findings and the shipper's `bash` call of the Node mergeability script. Source: headless build-task run, PR #160.

## [2026-11-28] ingest | taskflow 3.5.0: fixed size table for design, spec and plan agents

- `plugins/taskflow/design/workflows.md`: new section "Size-driven model and effort" (the user's table, reviewers on the writer's model at effort medium, `fable` and its fallback dropped, `SIZE` arg for the spec script, what is not verified live). `design/design-task.md` and `design/spec-and-plan-skills.md` lost their `fable` mentions. Source: user request in the session, branch `feature/fixed-size-models`.

## [2026-11-28] ingest | taskflow 3.5.1: shipper runs the mergeability script with node

- `agents/shipper.md` ran `bin/ship-ensure-mergeable.mjs` with `bash`, but it is a Node file; Ship stopped at mergeability and CI was not watched (live, taskflow 3.3.0). The call is now `node <resolved bin path> ...`; `workflows/ship.md` and a plugin-shape test say the same. `plugins/taskflow/design/review-task.md` lost the finding from its open list. Source: headless build-task run, branch `feature/fix-shipper-node-call`.

## [2026-11-28] ingest | taskflow 3.5.2: code-review job answers as JSON text with one re-dispatch

- `plugins/taskflow/design/review-task.md`: new 3.5.2 decision (review-task run 1: the forked `code-review` skill returned only "Skill execution completed" in a schema'd workflow job; probes live 2.1.332: with a schema 2 of 6 workflow jobs failed with the fork calling `StructuredOutput`, without a schema 0 of 10 failed; the schema is the likely cause, not a proven one), the code-review job now runs schema-less, is parsed fail-closed and dispatched once more unless its first answer is a parsed `ok`; the Agent-tool open finding narrowed (level `medium` worked, level `max` untested); the 3.5.2 live check recorded (built script via `Workflow({scriptPath})` on a scratch branch: `code-review ok`; not run: the 3.5.2 review-task skill around it, levels `xhigh`/`max`). Source: build-task run, branch feature/fix-review-code-review-job.

## [2026-11-28] ingest | taskflow 3.5.3: build-task and dispatch-task read the task text from $ARGUMENTS

- `plugins/taskflow/design/dispatch-task.md`: new bullet. build-task and dispatch-task declared `arguments: task_description`, which binds only the first word (live 2.1.332, taskflow 3.5.0: `--headless` rendered as the task text); both skills now read `$ARGUMENTS` (once each) like design-task; tests pin the absent key. Source: user report, branch `feature/fix-skill-named-arguments`.

## [2026-11-28] ingest | taskflow 3.5.4: review-task re-attaches a tip-detached HEAD and stops on any other moved HEAD

- `plugins/taskflow/design/review-task.md`: accepted-losses bullet. code-review's sub-agents ran `git checkout -q --detach <target>` during Review (live 2.1.332); the organize job (`branch`, `head`, `tip`, decided by `organizeBranchError`), the fixer (`branch`, `git switch` in the lossless state, check before any edit) and SKILL steps 8a/10a (re-attach after each workflow return) re-attach only a HEAD detached at the branch tip; step 11 refuses a commit off the branch; everything else fails closed. Skill text not run live.

Source: build-task run, branch `feature/review-branch-guard`.

## [2026-11-28] ingest | taskflow live smoke of the 2026-11-28 analysis (2.1.332, taskflow 3.5.0, headless with the advisor)

- `plugins/taskflow/design/review-task.md`: code-review evidence at the final tally of the analysis (with a schema 3 of 7 workflow code-review jobs failed, in every failure the fork called the job's `StructuredOutput` tool; without a schema 0 of 13 failed); the installed 3.5.0 shipper's `bash` call failed in runs 1 and 3, run 2 retried with `node` by itself, run 4 shipped (call not checked), the 3.5.1 prompt has not run in a real Ship; `$.tool.list()` does not list the advisor; new section "Open findings of the 2026-11-28 analysis" (explore-scribe false negative, advisor flag always false, fixer `commit` `""`, no base option in build-task; the 3.4.0 list stays open as it stands).
- `design/design-task.md`, `design/decide.md`: the Skill tool loaded design-task (runs 1, 2) and decide (runs 1, 5), the other decisions followed the loaded text, each answered by the advisor; all three headless re-runs used once (run 2), the stop line did not fire; Size lines five `M` (0.61 to 0.79) and one `L` (0.66); the effort parameter and the decider-agent path stay not run.
- `design/spec-and-plan-skills.md`: spec-task and plan-task ran through the Skill tool in run 1 (size M, no decide call) and run 5 (size L, both intent acceptances through decide), their `RESULT:` lines reached build-task; runs 2 to 4 ran the scripts directly; the resume paths did not run.
- `taskflow/tests/plugin-shape.test.ts`: the 3.5.2 evidence pins no longer contain counts.

Source: analysis of 2026-11-28, headless build-task runs on Claude Code 2.1.332 with installed taskflow 3.5.0; no plugin change, no version bump.

## [2026-11-28] ingest | Workflow agents, forked skills and the advisor in $.tool.list

- New `facts/workflow-agents.md`: inline skills work inside a Workflow-tool agent; a forked skill (`code-review`) in a schema'd workflow job can answer into the agent's `StructuredOutput` (3 of 7, 0 of 13 without a schema); code-review's sub-agents run `git checkout -q --detach <target>` in the shared working tree. Linked to taskflow's handling in `plugins/taskflow/design/review-task.md`.
- `facts/mods-engine-tools.md`: `$.tool.list()` does not list the `advisor` tool.
- `index.md`: line for the new page.

Source: taskflow analysis session 2026-11-28 (Claude Code 2.1.332), PRs #164 to #167 and this change (GitHub stack #168).

## [2026-11-29] ingest | CI tests only the packages a PR changes

- `decisions/ci-tested-set.md`: new page. `pr.yml` no longer tests every package when a file outside the packages changed (PR #164, taskflow plus wiki files, tested all 13). `.github/scripts/test-set.sh <from> <to>` prints `ALL` for any changed non-docs file outside the packages, else the readers of a changed `*.md`/`LICENSE` (plugin wiki section and a literal `git grep` of `tests/`); a `development/wiki/log.md` append is not looked up. The step tests the union of pnpm's `...[origin/<base>]` and `...<name>` per printed package. Rule in `.claude/rules/ci.md`; tests in `development/scripts/tests/ships.test.ts`.

Source: user request after PR #164, branch `feature/ci-relevant-tests`; no plugin change, no version bump.

## [2026-11-29] ingest | taskflow 3.5.5: shipped prompts drop stale and wrong text; build-task suggests /steward on GitHub PRs

- `facts/workflow-agents.md`: new section "Bundled /ship and /steward": the Skill tool answers "Unknown skill: steward" / "Unknown skill: ship" and `claude -p` refuses to start them (live 2.1.332, 2026-11-29); background sessions do not start them and they are GitHub-only (docs); a skill can only tell the user to type them.
- `index.md`: the workflow-agents line names the bundled /ship and /steward fact.
- `plugins/taskflow/design/workflows.md`: new bullet: build-task keeps its own Ship stage and, without `--headless` on a GitHub PR, its report suggests `/steward`.

Source: taskflow 3.5.5 stale-prompt audit (`/doctor prompt-audit`, Claude Code 2.1.332), branch feature/taskflow-stale-prompts; ships: build-task's report suggests /steward on GitHub PRs (not headless, not dispatched via --skip-branch-check), and dispatch-task refuses a task containing the delimiter line.

## [2026-11-29] ingest | taskflow 3.5.6: review commit check, ponytail skip, branch-keyed test evidence, get-environment without advisor

- `plugins/taskflow/design/review-task.md`: get-environment has four keys (the `advisor` key dropped) and reads the settings files, not the plugins loaded in the session. The advisor and fixer-commit bullets left the open-findings list for the new section "Fixed in 3.5.6 (2026-11-29)", which also covers the commit check, the ponytail skip and the branch-keyed test evidence.
- `plugins/taskflow/design/decide.md`: get-environment has no `advisor` key since 3.5.6.
- `facts/mods-engine-tools.md`: the `$.tool.list()` advisor fact notes that taskflow 3.5.6 dropped the key.

Source: Claude Code 2.1.332, taskflow 3.5.6, branch feature/taskflow-review-robustness.

## [2026-11-29] ingest | taskflow 3.5.7: check-file tool replaces the scribes' read-back

- `plugins/taskflow/design/review-task.md`: the explore-scribe false-negative bullet left the open-findings list for the new section "Fixed in 3.5.7 (2026-11-29)": the `mcp__taskflow__check-file` tool, a tool answer is final, fallbacks only on a missing schema or a failed call, the 8 MiB cap from the stat size (a missing size is refused, no read-then-check); the REVIEW_PATH bullet names the check-file result-files check.
- `plugins/taskflow/design/design-task.md`: the explore-scribe false negative is fixed in 3.5.7.
- `plugins/taskflow/design/workflows.md`: the scribes' size and lens names come from `check-file`.

Source: Claude Code 2.1.332, taskflow 3.5.7, branch feature/taskflow-file-check.

## [2026-11-29] ingest | taskflow 3.5.8: ship-pr bin runs the shipper's push and PR/MR create-or-update

- `plugins/taskflow/design/review-task.md`: the shipper bash-vs-node bullet left "Not verified" for the new section "Fixed in 3.5.8 (2026-11-29)": `bin/ship-pr.mjs` runs the Ship procedure and the shipper runs it once; GitLab and the behind/conflict remediation through ship-pr are stub-tested only.
- `plugins/taskflow/notes/migration.md`: new section "3.5.8: ship-pr.mjs and the shared mergeable module" with the ship-pr contract, the 540 s deadline and the one `ship-ensure-mergeable.mjs` contract change: a 120 s timeout per child process.
- Behaviour change: an empty or unresolved PLUGIN_ROOT now blocks ship before the shipper runs (before: the shipper skipped remediation and reported mergeState `unknown`).

Source: Claude Code 2.1.332, taskflow 3.5.8, branch feature/taskflow-ship-script.

## [2026-11-29] ingest | taskflow 3.5.9: jev-api hints read choice probabilities; CI cause becomes an advisory rerun signal

- `plugins/taskflow/design/jev-hints.md`: new page: the planner's `choice` question read at `probabilities[choice] >= 0.5` (not measured; reuses the size step's threshold), the ci-monitor-only CI hint, the `rerunSignal` rule with its 0.7 bar (not calibrated), samples, residuals and the five rejected alternatives.
- `plugins/taskflow/design/size-calibration.md`: the caveat that said both hints still use `confidence >= 0.6` is now a link to the new page.
- Behaviour change: ci-monitor's result carries `cause`/`causeProbability`, written only from a jev-api answer; the CI hint has no `base-broken` and only ci-monitor gets it; the ship script adds an advisory rerun sentence to the ci-fixer prompt when every failing job is flaky-infra at a probability from 0.7 to 1 and no rerun was tried.
- Two live jev-api samples (2026-11-29) are recorded as samples, not as a calibration.

Source: Claude Code 2.1.332, taskflow 3.5.9, branch feature/taskflow-jev-hints.

## [2026-11-29] ingest | taskflow 3.5.10: LSP for designer, design-reviewer, planner and branch-reviewer

- `taskflow/assets/agents/{designer,design-reviewer,planner,branch-reviewer}.md`, `taskflow/CLAUDE.md` and `taskflow/tests/plugin-shape.test.ts`: `"LSP"` after `"ToolSearch"` in the four allowlists, one byte-identical hint paragraph after the no-narration paragraph, pins for both.
- `plugins/taskflow/design/workflows.md`: new section "LSP for four code-reading agents" with the reasons, the read-only note, the live measurement and what is not verified.

Source: Claude Code 2.1.332, taskflow 3.5.10, branch feature/taskflow-agent-lsp.

## [2026-12-02] ingest | taskflow 3.6.0: verification toolchain in the plan, pre-review gate in implement

- `plugins/taskflow/design/verification-gate.md`: new page: the planner's `## Verification toolchain` section and per-task test rule, plan check 6, the strict baseline and final gate with one fix round, the changed-files format scope, the coverage rule split by runtime harness, the rejected alternatives B-H, residuals and what is not verified.
- `taskflow/.claude/rules/workflows.md` and `taskflow/CLAUDE.md`: `MODELS.gate` on `sonnet`, the verification gate as an inline role, the declaration-order and strict-baseline constraints.
- Behaviour change: the implement script stops with `stage: "Gate"` when the base is not green before wave 1, or when the merged branch is still not green after one gate fix round.

Source: taskflow 3.6.0, branch feature/build-task-tdd-test-gate.

## [2026-12-02] ingest | taskflow 3.6.1: no printed result line, a sub-skill return never ends the turn

- `plugins/taskflow/design/headless-stall-after-result-line.md`: new page: the headless stall after design-task's result line, its cause and the 3.6.1 change.
- `design/design-task.md`, `design/spec-and-plan-skills.md`: the `RESULT:` line is now hand-over values held in the conversation.
- Behaviour change: design-task, spec-task and plan-task print no `RESULT:` JSON; build-task reads their values and continues in the same turn.

Source: taskflow 3.6.1, branch feature/no-result-line-continue-turn.

## [2026-12-02] ingest | pilot migration graphmind-helper 0.2.8 to @kwitsch/vitest-plugin-claude-code-mod 0.10.0

- `graphmind-helper`: `claude-engine-vitest` replaced by the vitest plugin (own `vitest.config.ts`, `portable: "error"`); `tests/register.test.ts`, `tests/terms.test.ts`, `tests/support/kit.ts` moved to `claude-tests/` and run under both runners: 78 tests with identical names in both, plus 15 process tests (`tests/mcp.test.ts`), 93 in all as before (87 + 6).
- Tests that were green only under vitest, fixed: session.start without `cwd`, compact without messages, stubs of `session.start`/`prompt.submit` with the wrong result shape, an inline plugin closing over test-file state, and uses of matchers outside the official eight.
- Tooling findings: kwitsch/claude-code-plugin-tooling#147 (tool.call `{ result }`), #148 (closure in inline plugin), #33 comment (input and result validation). Workaround for #147: `both()` in `claude-tests/kit.ts`.
- `tsconfig.tests.json` maps `claude-code/testing` to the plugin's types (all plugins' claude-tests still type-check); the ambient declaration of the legacy kit is deleted. Open: the other plugins, then removal of `development/vitest/claude-engine/`; rerun against a published release before the 0.1.0 gate counts.

Source: claude-code-plugin-tooling#41.

## [2026-12-03] ingest | pilot re-run against @kwitsch/vitest-plugin-claude-code-mod 0.17.1

- `graphmind-helper` 0.2.8 moved from 0.10.0 to 0.17.1: 93 tests in vitest, 78 under `claude plugin test` (2.1.335), lint green.
- Workaround removed: `both()` in `claude-tests/kit.ts` and `built.test.ts` (tooling#147 fixed: a `tool.call` stub answering only `{ value }` now fails like the engine). tooling#148 fixed too: `portable: "error"` rejects an inline `register` that uses an outer variable.
- Still open: tooling#33 (stubs answering `{}` for `session.start`/`prompt.submit`, `{ value: {} }` for `prompt.submit` are accepted by vitest, the engine answers "no implementation for ..."). Nothing else to remove: `tsconfig.tests.json` mapping stays until every plugin migrated.

Source: claude-code-plugin-tooling#41.

## [2026-12-03] ingest | taskflow 3.7.0: get-environment session cache, chisle-review job, graphmind for restricted agents

- `plugins/taskflow/design/review-task.md`: get-environment answers five keys (`chisle` last), `graphmind` needs `graphmind which` exit 0, the module-memory cache with its drop points and why not lifecycle hooks, the chisle-review job and its unverified argument assumption.
- `plugins/taskflow/design/workflows.md`: graphmind detection moved into get-environment; the scout leaves Explore under graphmind; the restricted-agent scope rule (decider, pr-author, scout; spec-writer, explore-scribe, ci-monitor excluded).
- `taskflow/CLAUDE.md`, `taskflow/.claude/rules/workflows.md`: get-environment is the only availability probe; decider and pr-author allowlists; chisle job on `sonnet`.
- Behaviour change: build-task, design-task, plan-task and decide call get-environment instead of their own ToolSearch/`graphmind which` probes; review-task runs a chisle-review job when chisle is enabled.

Source: taskflow 3.7.0, branch feature/env-cache-chisle.

## [2026-12-03] ingest | taskflow 3.7.0: get-environment reports the advisor from advisorModel

- `plugins/taskflow/design/decide.md`: the `advisor` key is back, read from a non-empty `advisorModel` in the settings (`$.tool.list()` never lists the advisor); decide asks the advisor only when it is true and falls back to the decider agent when the call fails.
- Behaviour change: get-environment answers six keys (`advisor` last); decide step 4 reads it instead of checking its own tool list.

Source: taskflow 3.7.0, branch feature/env-cache-chisle, user remark that the advisor is optional too.

## [2026-12-03] ingest | jev-api 0.7.3 migrated to @kwitsch/vitest-plugin-claude-code-mod 0.18.0

- `jev-api`: `claude-engine-vitest` replaced by the vitest plugin (own `vitest.config.ts`, `portable: "error"`, no `@shared`). The kit-based tests of `tests/register.test.ts` (60) and `tests/overflow.test.ts` (55) moved to `claude-tests/` with a shared `kit.ts`; the 5 binary-only tests there are gone (3 are covered by the merged set, the transport-server and `tool.check` ones re-added as kit tests): 159 mod tests with identical names under vitest and `claude plugin test` (2.1.336). Baseline 424 vitest tests in 11 files, now 427 in 14 (the live smoke runs when `JEV_URL` is set, as before; 426 without).
- Not kit-based, stay vitest-only in `tests/`: the 57 hand-driven hook tests of the old register file (now `direct.test.ts`, including the ones that step `Date.now` with fake timers), the opt-in live smoke (`live.test.ts`) and `kit-drift.test.ts` (`claude-tests/kit.ts` is a copy of `tests/support/questions.ts`).
- Test-side fixes the engine required (no tooling gap): `session.start` input with `cwd`/`surface`/`isInteractive`; a `tool_use_id` the engine adds to a `$.tool.call` input (compared with it exempt); a refused `$.env.get` / `$.http.fetch` reaches the model with the engine's own prefix (`jev-api: $.env.get: ...`); one hook per event for a test (`on("tool.register" | "env.get" | "clock.after")` next to the kit's mock failed "registered twice": `setup` options `toolName`, `envGet`, `noClock`); `mock.env` is a copy under `claude plugin test`, so the test that switches a variable between calls answers `env.get` itself; options of another type than `userConfig` declares (overflow `5`/`null`, timeout `"10"`) are refused by the engine at load, so those 3 rows moved to `direct.test.ts`; stubs with `{ value }`, a `clock.now` stub where the test owns `clock.after`.
- Laxer under vitest than the engine, same family as tooling#33 (the engine-valid tests pass in both): duplicate `on` for one event, an option not checked against `userConfig`, `mock.env` reading its object live. No blocker; `development/vitest/claude-engine/` stays until every plugin has moved.

## [2026-12-03] ingest | universal-lint 0.19.1 moved to @kwitsch/vitest-plugin-claude-code-mod 0.23.0

- `universal-lint`: `claude-engine-vitest` replaced by the vitest plugin (own `vitest.config.ts`, `portable: "error"`); `tests/register.test.ts` moved to `claude-tests/` and replaces the 5 binary-only duplicates there: 34 mod tests with identical names in both runners (the session.end pending-poll test restored), 542 under vitest as before (509 in `tests/`). `node:assert` calls became `expect`, `WAKE_TEXT` is a literal in the test (a built plugin has no `src/` beside it), the 5000-key test takes `timeoutMs: 30_000` (the engine's default is 5 s).
- Test-side fixes the engine required: `cwd` in the `session.start` input and answer, `session.end` answering `{ sessionId }`, a full `turn.complete` input.
- Was blocked by kwitsch/claude-code-plugin-tooling#202 (stub shape of the mod's own `$.prompt.submit` differed between the engine and the vitest plugin); fixed in the plugin, bumped to 0.23.0, all 33 mod tests pass in both runners.

## [2026-12-03] ingest | jevfort 0.14.3: mod tests moved to @kwitsch/vitest-plugin-claude-code-mod 0.26.1

- `jevfort`: `claude-engine-vitest` replaced by the vitest plugin (own `vitest.config.ts`, `portable: "error"`, the manifest's `userConfig` defaults as options); the seven kit-based test files and `tests/support/kit.ts` moved to `claude-tests/` as one set; the 8 old binary-only tests there are absorbed. 361 tests under `claude plugin test` (all green, 2.1.336), 376 under vitest (361 + 15 in `tests/`): 381 before, minus 7 rows that handed `routing` a non-boolean (the engine never loads the mod with one), plus 2 drift tests; 5 pure tests and 2 drift tests stay in `tests/`.
- Test-side fixes (engine as referee): one stub per event (`setup` + `over`/`below`/`beneathCheck` in `claude-tests/kit.ts`, replacing stacked stubs), engine shapes for `session.start`/`session.end`/`turn.complete`/`prompt.submit`/`session.compact`/`tool.call`, `tool.check` stubs that let the mod's own request through, an own `env.get` stub (the engine's `mock.env` copies), plain-data rows only, `clock.sleep` of the mock, inline plugins as methods with no outer state, the effort fixture as a `.ts` data module.
- Update 2026-12-04: plugin 0.26.1 fixes tooling#208, #209 and #232 (`strictSandbox: { size: false }`); nothing is blocked any more. Original state: the sandbox check refuses `src/hooks/register.ts` (73874 characters, limit 65536; built bundle 42477), so all 361 fail under vitest (against the built `register.js` 355 pass); six tests that hook ahead of a mock's stub with closures throw `mock: pass the test's own on` under vitest and pass under the engine. Filed as kwitsch/claude-code-plugin-tooling#208 (mod source above the size limit), #209 (mock with a wrapped `on`) and #210 (`clock.set` backwards); the other lax points are #205, #206, #207. Related to tooling#197, #33, #203 (jevfort needs no controlled `Date.now()`).
- Page: `development/wiki/plugins/jevfort/design/vitest-plugin-migration.md`.

## [2026-12-04] ingest | dprint 0.15.1 moved to @kwitsch/vitest-plugin-claude-code-mod 0.26.1

- `dprint`: the notice hook tests moved to `claude-tests/notice.test.ts` (in-memory file tree instead of temp dirs, `node:assert` as `expect`, `session.start` with `cwd`): 48 cases with identical names under vitest and `claude plugin test`, replacing the 6 binary-only duplicates. `claude-engine-vitest` is no longer a dependency of dprint.
- tooling#203 was closed as by design: a mod's own `Date.now()` is the real clock in both runners, only `$.clock.now()` follows `mock.clock`. dprint took the second route: `probe.ts` reads the time through `clockNow($)` (`$.clock.now()`, wall clock when the engine refuses it), `withinMs` takes the current time, and the 7 tests that stepped `Date.now()` with `vi.setSystemTime` now step `clock.advance`.
- Pitfall found by the concurrency test: the toast check and the `st.shownAt` stamp must stay one synchronous step, so the clock is read before the check (an `await` between them let two concurrent events both toast); `dprintProblem` reads the clock before its cache check for the same reason.

Source: claude-code-plugin-tooling#41.
