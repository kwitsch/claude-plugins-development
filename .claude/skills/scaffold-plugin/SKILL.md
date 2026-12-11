---
name: scaffold-plugin
description: Scaffold a new Claude Code plugin in this repository with the repo layout (<name>/package.json, assets/, src/, test/). Use when the user asks to create, add, scaffold or start a new plugin here.
argument-hint: "[plugin-name] [one-line description]"
disable-model-invocation: false
---

# scaffold-plugin

Creates `<name>/` at the repo root following the layout in the root `CLAUDE.md`. Never overwrites an existing plugin directory.

## Step 1 — Collect inputs

Use `AskUserQuestion` for anything missing. Parse `$ARGUMENTS` first (`<name> [description]`).

- **name** — kebab-case, `^[a-z][a-z0-9-]*$`. Abort if `<name>/` already exists.
- **description** — one sentence.
- **components** (multi-select): `skill`, `hook` (command hook), `mods` (function-hooks module), `agent`, `mcp`. Only `hook`, `mods` and `mcp` need `src/` TypeScript; the others are plain markdown in `assets/`.
- **hook event** (if `hook` chosen): e.g. `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`.

## Step 2 — Create the directory tree

From the repo root, copy templates from `${CLAUDE_SKILL_DIR}/templates/` and substitute `__NAME__`, `__DESCRIPTION__`, `__AUTHOR__` (`__AUTHOR__` = current `git config user.name`):

```bash
name=<name>
mkdir -p "$name"/{assets,src,test}
T="${CLAUDE_SKILL_DIR}/templates"
sed -e "s/__NAME__/$name/g" -e "s/__DESCRIPTION__/<description>/g" -e "s/__AUTHOR__/$(git config user.name)/g" "$T/package.json" > "$name/package.json"
cp "$T/tsdown.config.ts" "$name/tsdown.config.ts"
sed "s/__NAME__/$name/g" "$T/CLAUDE.md" > "$name/CLAUDE.md"
sed "s/__NAME__/$name/g" "$T/README.md" > "$name/assets/README.md"
```

In `$name/tsdown.config.ts`, delete the `hooksTemplate` line when neither `hook` nor `mods` was chosen and the `mcpTemplate` line when `mcp` was not chosen. The build is the published preset `@kwitsch/tsdown-preset-claude-code` (`.claude/rules/tsdown-build.md`); hand-written shipped files go in `assets/` at their `plugin/` path, never in `plugin/` (the build empties it).

Per selected component:

- **skill** → `assets/skills/<skill-name>/SKILL.md` from `templates/SKILL.md` (frontmatter `name`, `description`; body = instructions). A skill script is `src/skills/<skill-name>/<script>.ts` (line 1 `#!/usr/bin/env node`), listed in `tsdown.config.ts` as `scripts: { skills: { "<skill-name>": ["src/skills/<skill-name>/<script>.ts"] } }` and built to `plugin/skills/<skill-name>/<script>.mjs`; the SKILL.md must name `<script>.mjs`.
- **hook** → `src/hooks/<event-kebab>.ts` from `templates/hook.ts` (line 1 stays `#!/usr/bin/env node`) and `hooks.template.json` from `templates/hooks.template.json` (substitute `__EVENT__` and `__EVENT_KEBAB__`). The build writes `plugin/hooks/<event-kebab>.mjs` and a `plugin/hooks/hooks.json` that starts it as `"command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/hooks/<event-kebab>.mjs"]`. Add `test/<event-kebab>.test.ts` from `templates/hook.test.ts`.
- **mods** → `src/mod/register.ts` exporting `register(on, options)` (model: `decide/src/mod/register.ts`; the standard is `.claude/rules/plugin-standard.md`); `hooks.template.json` gets `"mod": "./src/mod/register.ts"` (the whole file `{ "mod": "./src/mod/register.ts" }`, or the key beside `hooks` when `hook` is also chosen). Built to `plugin/hooks/register.js`; the generated `hooks.json` lists `./register.js`. Tests: `pnpm --filter <name> add -D @kwitsch/vitest-plugin-claude-code-mod@catalog:`, `cp "$T/vitest.config.ts" "$name/vitest.config.ts"`, `mkdir -p "$name/src/mod" && cp "$T/register.test.ts" "$name/src/mod/register.test.ts"`, set the `test` script of `<name>/package.json` to `vitest run`, and add `"<name>/src/mod/register.test.ts"` to the `exclude` of the root `vitest.config.mts`. No `claude-tests/`, no `test:plugin`.
- **agent** → `assets/agents/<agent-name>.md` with frontmatter `name`, `description`, `tools`.
- **mcp** → `src/bin/mcp.ts` (zero-dep stdio JSON-RPC, line 1 `#!/usr/bin/env node`) and `mcp.template.json` = `{ "mcpServers": { "<name>": { "command": "./src/bin/mcp.ts" } } }`; built to `plugin/mcp/mcp.mjs`, and the generated `.mcp.json` starts it with `node`. Dual-era from the start (answer `initialize` and `server/discover`): follow `.claude/rules/mcp-dual-era.md`. Add a test for both eras.

If none of `hook`, `mods` and `mcp` was chosen there is no source entry, and the standard has no build for such a plugin: stop and report that a skills-only plugin is not supported yet.

## Step 3 — Build and verify

```bash
pnpm install
pnpm --filter <name> build   # Node 26
pnpm exec oxlint
pnpm --filter <name> test
claude plugin validate <name>/plugin
```

All must pass. Fix template substitutions; never edit anything under `plugin/` (the build empties and regenerates it).

## Step 4 — Report

List the created files and the commands above. Do not commit unless asked.

## Rules recap

- `<name>/package.json` is the only place for `version`, `description`, `author`, `keywords` and `claudePlugin` (required, `{}` at least: marks the package as a plugin for CI; holds plugin-only manifest fields such as `userConfig`); `tsdown.config.ts` forwards `claudePlugin` as the preset's `manifest`, and `pnpm build` generates `plugin/.claude-plugin/plugin.json`.
- Only the entries named in `hooks.template.json`, `mcp.template.json` and `scripts` of `tsdown.config.ts` are built, each into one self-contained file; every other `src/` module is inlined (`.claude/rules/tsdown-build.md`). Template commands are relative `.ts` paths without arguments.
- Scripts used by several components (skills, hooks, MCP) go in `src/bin/<name>.ts`, listed under `scripts: { bin: [...] }` → `plugin/bin/<name>.mjs`.
- Runtime code: `node:` builtins only.
- New sources are `.ts`: a relative import reads `./x.js` (the build inlines it). Tests follow `.claude/rules/hook-tests.md`: a function-hooks plugin runs `src/mod/register.test.ts` through `@kwitsch/vitest-plugin-claude-code-mod` only (shared fakes in `test/support/` once it has several test files); a command hook spawns its built `.mjs`. Lint and layout follow `.claude/rules/plugin-standard.md` (no `oxlint-disable`, split modules instead).
