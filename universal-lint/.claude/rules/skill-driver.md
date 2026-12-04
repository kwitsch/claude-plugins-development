---
paths:
  - "src/skills/**"
  - "assets/skills/**"
  - "tests/skill.test.ts"
---

# Skill design (`universal-lint`)

- User-only `/universal-lint:universal-lint` command: a free-text file selector, then the colocated `lint-files.mjs` driver. `disable-model-invocation: true`; no `userConfig`; the skill dir is self-contained, no references to other plugins (tested).
- The driver imports `lintFilesHandler` from `src/hooks/lint-core.ts` (inlined by the build) and passes it the whole resolved list. It prints the returned blocks joined by a blank line, then `universal-lint: N block(s) with findings.` (or `universal-lint: no findings.`). It has its own empty state: no server, no shared probe file.
- `lintFilesHandler` plans each file with the hook's own helpers (`chainEntryFor`, `planChainLint`) and groups files by tool, local bin, spawn cwd and argv minus the file target (go/cargo: full argv, one run per package dir / crate). One `runLintTool` spawn per group chunk of at most `BATCH_MAX_FILES` (100) files; tsc once per resolved tsconfig. No `coalesceProjectCheck`, no edit-range gate (whole-file). One spawn at a time, each in its own process group killed as a whole on timeout.
- Block text is `truncate(text, MAX_CONTEXT_CHARS * files)`; tsc blocks keep `MAX_CONTEXT_CHARS`.
- Report: one block per tool run, `universal-lint: <tool> found issues in <targets>:` naming every file of the run, also those the tool found clean; batched output is the tool's own, not split per file.
- A multi-file chunk with a skip verdict, spawn error, signal or timeout reruns its files one at a time (no bisect, per-spawn timeout unchanged); a single file that still fails or times out is dropped.
- Root: `$PWD` when it names the same directory as `process.cwd()` (always the real path), else `process.cwd()`. With a symlinked session cwd (root `hook-file-safety.md`) a real-path root rejects the local bin dir as outside it and the file goes unlinted. A listed path under the real cwd (SKILL.md's `git rev-parse --show-toplevel` prefix) is respelled under the symlinked root for the same reason (tested).
- Read-only: the driver never runs an autofix path. Fail-open per file, chunk and tsconfig group; always exits 0 (2 only for a missing `<listfile>` argument).
- Invocation contract: `assets/skills/universal-lint/lint-files.reference.md`. `SKILL.md` has Claude `Write` the list as a new `<dir>/list.txt` in a `mktemp -d` directory (tested), calls `node ${CLAUDE_SKILL_DIR}/lint-files.mjs "<dir>/list.txt"`, and must never contain the exclamation-mark-plus-backtick preprocessor sequence (tested).
