# cc-knowledge

Answers questions about authoring and configuring Claude Code from bundled reference files, and reviews, creates, compresses and audits Claude Code components against them. One function-hooks module (`src/mod/`, the plugin standard layout) reroutes the built-in `claude-code-guide` agent to the plugin's expert; skill scripts live in `src/skills/<skill>/`.

Path-scoped rules in `.claude/rules/` load with matching files and hold the per-component constraints.

## Development tooling (not shipped)

Project skills `update-cc-references` (refreshes the reference files from the official docs; `sources.json` maps files to docs) and `dispatch-cc-references-update` (starts a refresh in a background session), plus the agent `.claude/agents/cc-reference-validator.md` that the refresh's contradiction gate dispatches. They are user-only and edit `assets/skills/cc-reference/references/` in place; their `release` step bumps the patch version in `package.json` and runs `pnpm --filter cc-knowledge build`. Never edit `plugin.json` by hand.

## Constraints

- Adding a component needs a deliberate design decision.
- `cc-author`, `memory-audit` and `cc-author-planner` extend the lookup-review pair into lookup-author-review, all sourced from `cc-reference`: no duplicated reference text. `claude-code-expert` answers only from `cc-reference` (never from training memory); live docs only through `cc-reference`'s `WebFetch` fallback.
- `memory-audit`, `lsp-audit` and `repository-audit` deliberately have no `cc-` prefix: do not "restore" one.
- Reference files and the other markdown shipped in `plugin/` are named `*.reference.md` (`SKILL.md` aside). Renaming one means updating the `cc-reference` section index, `sources.json`, the README, the agents and the tests.
- Versioning is the root rule: `version` only in `package.json`, no description date stamp, no manual tags.
- No `userConfig`: `claudePlugin` is `{}`.
- A plugin name must not start with `claude-` (Claude Code reserves those for its own plugins).
