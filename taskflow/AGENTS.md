# taskflow

- Each skill's `SKILL.md` and each workflow's colocated reference document define its contract. Keep internal workflow roles explicitly identified and pass structured results through the documented hand-off fields.
- Pipeline artifacts and agent reports are written in English regardless of the task language. Repository source, documentation, commit messages, and PR titles and descriptions are English as well.
- Workflow scripts are shipped assets. Add new or renamed workflow files to `pluginBuild.assets` and update the focused tests.
- `dispatch-task` is self-contained and does not run git operations in its skill script. Respect the project's `worktree.baseRef` setting (`"head"` uses the current HEAD) rather than assuming a worktree always starts at the default branch; resumed runs may use `--skip-branch-check`.
- `review-task` must not push, merge, or commit after HEAD leaves the work branch. Shipping must not force-push, merge, auto-merge, or retarget a PR.
- Jev and Graphmind hints are integrations with their declared plugins; preserve their tool names and structured input contracts.
- The bars on Jev's probabilities (size, planner complexity, CI failure cause) hold for every model measured so far. Run `pnpm --filter taskflow calibrate` (needs the Jev variables of jev-api) for a new model or a changed question text; it exits 1 when a bar no longer fits. Give that model its own bar then, as `decide` and `jevfort` do.
