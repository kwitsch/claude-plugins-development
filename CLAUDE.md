# CLAUDE.md

Development repository for Claude Code plugins. One top-level directory per plugin, named after the plugin.

`development/` holds shared developer tooling, no plugin: see `development/CLAUDE.md`.

## Commands

```bash
pnpm install                 # once, at repo root (workspace)
pnpm -r build                # build every plugin
pnpm -r test                 # run every plugin's tests (no build needed)
pnpm lint                    # oxlint (lint + type check) over the workspace, then plugin-specific lint scripts
pnpm --filter <name> build   # one plugin
pnpm --filter <name> test:plugin   # legacy mods only (claude-tests/ under claude plugin test, needs claude)
claude plugin validate <name>/plugin
```

## Rules

- `.mjs` and `plugin/hooks/*.js` are build output only; every hand-written module is `.ts` (Node 24 and vitest strip the types; `src/` is built by `pnpm build`).
- Never edit anything under `*/plugin/` — change `src/`, `assets/`, the templates, `<name>/tsdown.config.ts` or `<name>/package.json` and run `pnpm build` (the build empties `plugin/`); it is git-ignored, never commit it. `.claude/settings.json` denies writes to `*/plugin/**/*.mjs`, `*/plugin/hooks/*.js` and `*/plugin/.claude-plugin/plugin.json`.
- Version bump = edit `version` in `<name>/package.json`. A PR into `main` that changes a plugin's build inputs (the list is in `.claude/rules/ci.md`) must bump it higher than on `main` and not yet tagged `<name>-<version>` here or in kwitsch/claude-plugins (Dependabot excepted); a plugin is released only when a push changes both its build inputs and its version (`.github/scripts/ships.sh`). Tests, scripts, `CLAUDE.md`, `.claude/` need no bump and are not released.
- Plugin standard (model: `decide/`, details `.claude/rules/plugin-standard.md`): mod in `src/mod/` (never `src/hooks/`, which is for command-hook scripts), one test set under the vitest plugin (no `claude-tests/`, no `test:plugin`), contract types in `src/types/`, no `oxlint-disable` (split modules instead), no empty catch (debug log line), and a dependency check at the start of every plugin task, vendored bundles included. Other plugins move to it at their first change.
- New plugin: use the `scaffold-plugin` skill (`.claude/skills/scaffold-plugin/`). Never hand-copy the layout.
- Runtime code in `plugin/` must be zero-dependency Node (`node:` builtins only); `node_modules` is not shipped. Exceptions: vendored third-party bundles `plugin/**/vendor/*.mjs` built by the preset's `bundles` option (universal-format's prettier; jev-api's `ai`, `ai-sdk-provider-claude-code`, `@ai-sdk/typesafe-ai`, `zod`, `@modelcontextprotocol/server` through `src/mcp/vendor.ts`).
- MCP servers are dual-era (2025-11-25 `initialize` and 2026-07-28 `server/discover`, tasks only when asked): follow `.claude/rules/mcp-dual-era.md`, model `dprint/src/mcp/server.ts`.
- Commit messages: no `Co-Authored-By:` trailer, no "Generated with" footer.

## CI

PR, Dependabot, Release and Sync workflows: `.claude/rules/ci.md` (loads with `.github/**`). Job `changed-plugins` is the required status check on `main` — do not rename it.
