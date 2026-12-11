---
paths:
  - "*/tsdown.config.ts"
  - "*/hooks.template.json"
  - "*/mcp.template.json"
  - "*/assets/**"
  - "*/src/**"
  - "*/scripts/**"
  - "*/plugin/**"
  - "development/shared/src/**"
---

# Rule: the plugin build

Every plugin is built by `tsdown` with `@kwitsch/tsdown-preset-claude-code` (versions: `pnpm-workspace.yaml` catalog; a plugin may pin another preset version). Entries, outputs, the self-contained-file rule, bundles/files and the layout check are the preset's: see its README. Repo-specific:

- `tsdown.config.ts` is `export default await pluginConfig({ ... manifest: claudePlugin ... })` with `claudePlugin` read from the plugin's own `package.json` (the preset ignores that key; forwarding it keeps `userConfig` and `dependencies`). `overrides.alias["@shared"]` only where `@shared` is imported.
- Hand-written shipped files (`README.md`, `skills/**`, `agents/*.md`) live in `<name>/assets/` at their `plugin/` path, except a shipped contract `.d.ts`, which is source (`src/types/`, copied by `files`; `plugin-standard.md`); nothing under `plugin/` is hand-edited (the build empties it).
- Mods import no engine types (`claude-code`) outside `register.ts`: type the used `$`/`on` members structurally. A mod is `src/mod/register.ts` (`plugin-standard.md`).
- A command hook is `src/hooks/<hook-name>.ts` named after the hook that calls it; one that several events call is named after what it does (`watch-paths`). Template commands are relative `.ts` paths without arguments in the string.
- Skill scripts: `scripts.skills` output is `plugin/skills/<skill>/<name>.mjs` and `assets/skills/<skill>/SKILL.md` must name it.
- A module another entry inlines must not start work at import (top-level `main()`, stdin loop, server start): keep the entry a separate file that only calls it.
- `@shared/<name>.js` (`development/shared/src/`) may be imported by any bundled file, the mod entry included; code inlined into a mod loads in the engine, so [claude-code-hook-facts.md](claude-code-hook-facts.md) applies to it. A change there, or of the preset or `tsdown` version, is a build-input change that needs each affected plugin's version bump.
- `scripts/*.ts` (build steps, dev tools) run by Node's type stripping: erasable syntax only (no `enum`, `namespace`, parameter properties) and sibling imports with the real extension (`./x.ts`).
- `validate: false` only for a by-design warning, with a one-line comment.
- After a change of `src/`, `assets/`, a template, `package.json` or `tsdown.config.ts`: `pnpm lint && pnpm --filter <name> build && pnpm --filter <name> test`, then commit only sources. `pnpm lint` passes with 0 findings; no `oxlint-disable` without a stated reason.
- Build steps that clean or write under `plugin/` must not follow symlinks (`lstat`, skip links).
- Tests import `src/` and never touch `plugin/`: [hook-tests.md](hook-tests.md).
