# claude-plugins-development

Development repository for claude-plugins

## Dev container

`.devcontainer/` holds a VS Code dev container with every tool the repository uses except Claude Code: Node 26, pnpm, dprint, GitHub CLI, jq and git. `pnpm install` runs on creation. The dprint and oxc extensions format (dprint) and lint with autofix (oxlint, type-aware) on every save.
