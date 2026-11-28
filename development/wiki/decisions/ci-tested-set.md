# CI tested set: which packages a PR tests

A PR's CI run tests pnpm's changed packages and their dependents, plus the readers of a changed docs file that `.github/scripts/test-set.sh` finds; a file outside every package that is no docs file re-checks every package (user decision 2026-11-28).

## Decision (user, 2026-11-28)

- Origin: the user saw PR #164 (taskflow plus wiki files) test all 13 packages although only taskflow changed, and asked that a PR run only the tests relevant to it. Before: pnpm's `...[origin/<base>]` lists the workspace root project for any file outside a package (wiki, `.claude/**`, root docs) and `pr.yml` answered a root hit with every package (observed, PR #164 CI run).
- Now `pr.yml` calls `bash .github/scripts/test-set.sh "origin/<base>" HEAD` and tests the union of pnpm's `...[origin/<base>]` and one `...<name>` selector per package the script prints (dependents are pnpm's, not a bash graph). A non-zero exit of the script or an `ALL` line tests every package; a failing `pnpm list` still fails the job.
- The script classifies each changed file by type, per file:
  1. Package file (its dir is a workspace package: `<dir>`, `development/vitest/<dir>`, `development/scripts`, `development/shared`, with a `package.json` at either ref): nothing added, pnpm selects the package and its dependents.
  2. Docs (outside every package, `*.md` or `LICENSE`): looked up for readers: the plugin of `development/wiki/plugins/<plugin>/` (when that plugin is a workspace package) and every package whose `*/tests/*` file contains the changed path as a literal (`git grep -F` at run time, no hand-kept map). "No test names the path" is the normal result (exit 0, nothing added).
  3. Everything else outside the packages prints `ALL`: all of `.github/**` (also its `*.md`), root config and lockfile, scripts and settings under `.claude/**` (cc-knowledge's tests read `.claude/skills/update-cc-references/*`), any unlisted path. A deny-list of docs, so a new file or directory fails closed.
- `development/wiki/log.md` is append-only by the wiki's own rule and almost every PR appends to it; taskflow's tests only use `expectHas` presence checks on it (verified by reading the tests). A change that removes no line (`git diff --numstat` removed-count 0) triggers no lookup; an edited or removed line is looked up like any docs path.
- Base: `pr.yml` passes `origin/<base>`, the same ref pnpm's filter gets; the script diffs `<from>...<to>` (three-dot, merge-base semantics). pnpm diffs `<ref>` against the working tree (two-dot), which equals this only while `origin/<base>` is still the first parent of GitHub's merge commit (`HEAD` in PR CI); a re-run of an old job after the base moved makes pnpm count the base's newer changes and the script not. Changed files are listed with `--no-renames`, so a renamed page is also looked up under its old path.
- A wiki section without a workspace package (a former plugin) and a page directly under `development/wiki/plugins/` add no package and the script exits 0. Only a bad ref or a `git grep` status of 2 or more fails closed.
- `pkg_dir` in the script repeats the `packages:` patterns of `pnpm-workspace.yaml`; a test in `development/scripts/tests/ships.test.ts` compares both, so they cannot drift silently.
- PR #164 after the change: `test-set.sh` on #164's historical commits (merge-base `9005bab` to `origin/feature/fix-shipper-node-call`) prints exactly `taskflow`; `test-set.sh origin/main HEAD` on this branch prints exactly `ALL` (it changes `.github/`). The step's whole selection (pnpm's union with the printed names, root skipped) on scratch commits (measured 2026-11-29): a wiki-only change in dprint's section tests dprint only; a root `CLAUDE.md` change tests cc-knowledge, taskflow and universal-lint (their tests name `CLAUDE.md` as a substring: an accepted over-test); a `.oxlintrc.json` change tests all 13 packages; a jevfort change plus a `log.md` append tests jevfort only. The merged commits of #164 to #169 each yield `taskflow` only, where CI tested all 13; a bad ref exits non-zero, so the step tests everything (measured 2026-11-29). Not yet seen in a CI run: this change edits `.github/`, so its own run tests everything.

## Rejected

- A. `pnpm --changed-files-ignore-pattern` for docs paths: the pattern applies to every changed file, so it can only drop paths and cannot say which package reads a dropped file (the readers still need a second mechanism); its glob semantics in pnpm 11.20 are unverified and it must be anchored to avoid dropping package files such as `taskflow/assets/agents/shipper.md`.
- B. A static reader map in the script: silent drift, a new test that pins another root file is never run for that file's change (a fail-open error nobody sees).
- D. Replacing pnpm's `[ref]` selection by bash: re-implements workspace discovery and dependents.
- E. An allow-list of root config files for `ALL`: a new shared config file would silently test nothing.
- `paths-ignore` on the workflow: already removed 2026-11-25, see [tsdown-plugin-build](tsdown-plugin-build.md).

## Known limits

- The lookup is a literal substring search: a test that builds a repo path from parts, or reads a whole directory (`readdir` of `development/wiki/`), is not found, so a change to that docs file under-tests. Write the literal path in the test. A wiki page of a plugin also hits the plugin-section rule, a second net.
- The pattern is the full repo path as a substring: a short root path (`README.md`, `CLAUDE.md`) or a root `.claude/rules/<x>.md` also matches tests naming `<plugin>/README.md` or `<plugin>/.claude/rules/<x>.md`; that over-tests, it never under-tests.
- Only `tests/` is searched, not `claude-tests/`: CI never runs them ([test-layers](test-layers.md)); a docs change read only by a `claude-tests/` file runs locally (`test:plugin`).
- Every non-md file under `.claude/**` and `.github/**` re-checks every package: conservative by decision.
- Test sources under `*/tests/*` are searched too, so a test file must never contain the literal of a real docs page it does not read (`ships.test.ts` builds the log path from parts).

Rule: [ci.md](../../../.claude/rules/ci.md) (Tested set).
