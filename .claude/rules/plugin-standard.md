---
paths:
  - "*/src/**"
  - "*/test/**"
  - "*/claude-tests/**"
  - "*/package.json"
  - "*/tsdown.config.ts"
  - "*/vitest.config.ts"
  - "*/hooks.template.json"
  - "*/assets/**"
---

# Rule: the plugin standard (model: `decide/`)

`decide/` (0.1.3, PR #225) is the reference layout. A plugin that does not follow it yet is moved to it at its first change (its own PR or commit, before the change itself); do not migrate plugins nobody asked to touch.

## Before the work: dependencies

- At the start of every task on a plugin, check its dependencies for updates: the `catalog:` entries it uses (`pnpm outdated -r --filter <name>`) and, above all, the vendored bundles built through the preset's `bundles` option (universal-format's prettier packages, jev-api's `ai`, `ai-sdk-provider-claude-code`, `@ai-sdk/typesafe-ai`, `zod`, `@modelcontextprotocol/server`), which Dependabot updates like any other dependency, and rolldown, the only dependency Dependabot ignores (`.claude/rules/ci.md`). Read the release notes (`stalemap`), update, and name the bump in the PR body. A catalog bump changes no plugin's `package.json`; a vendored bump is a build input and needs the plugin's version bump.

## Layout

- The mod is `src/mod/register.ts` (`hooks.template.json`: `{ "mod": "./src/mod/register.ts" }`) with its modules under `src/mod/**`. `src/hooks/` holds only command-hook scripts, `src/bin/` bin and MCP scripts, `src/skills/<skill>/` skill scripts.
- `register.ts` is the only module that touches `$` (the engine rejects `$` in imported functions); `$`-free logic goes to modules that take closures (decide: `steps/` over a `TurnIo`). Mods import no engine types outside `register.ts`; type inputs structurally.
- A shipped contract (`plugin.json` `"types"`, needed when another plugin depends on this one) is `src/types/<name>.d.ts`, copied by the preset's `files` option (`files: { "types/<name>.d.ts": "src/types/<name>.d.ts" }`) and allowed by `pluginBuild.assets`; never under `assets/`, never declared a second time in `register.ts`. Both TS programs include `*/src/types/*.d.ts`.

## Lint

- `pnpm lint` passes with 0 findings and without `oxlint-disable`. A rule that fires is a design signal: split a module by responsibility into subfolders instead of disabling `landmines/max-exports-per-module` (6 exports, types count), and keep `max-file-lines` (500), `max-files-per-directory` (20) and `no-prefix-cluster` (3 siblings sharing a prefix) green the same way. A disable stays only where no code change can satisfy the rule, with its reason on the line.
- No empty catch: a swallowed failure leaves a debug line (`$.ui.log(text, { to: "debug" })` in a mod, the plugin's log elsewhere) or returns a fallback whose name says why. A pure parser may return `undefined` for unparsable input.
- Comments: only TSDoc on exported names and single-line `// WARNING:` lines for footguns (`landmines/no-comments`).

## Tests

- One test set, all under vitest (`pnpm --filter <name> test`). A mod's tests are `src/mod/register.test.ts` on `claude-code/testing`, run by `@kwitsch/vitest-plugin-claude-code-mod` (`vitest.config.ts`: `claudeCodeMod({ mod: "./src/mod/register.ts", portable: "error" })`). No `claude-tests/`, no `test:plugin`, no copies of `src/` constants: tests import them from `src/`; the root `vitest.config.mts` excludes the kit-only mod test.
- User- and model-facing texts (notices, prompts, refusals) are pinned as literals once, in their module's unit test, so a test comparing against the imported constant cannot hide a changed text.
- A deviation of the vitest kit from Claude Code (`claude plugin test`, probed in a scratch plugin) is filed in kwitsch/claude-code-plugin-tooling; the test works around it behind a `// WARNING:` line naming the issue, and the workaround goes when the fixed version is in the catalog.
- When moving a plugin to this layout: run its old `claude-tests/` once under `claude plugin test` against the new build, compare the test counts, and say in the commit what was dropped on purpose (`hook-tests.md`, "Count after a rewrite").
