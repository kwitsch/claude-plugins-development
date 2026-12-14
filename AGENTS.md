# Repository instructions

## Language

Write repository documentation, source comments, commit messages, and pull request titles and descriptions in English.

## Repository layout and commands

Each top-level plugin directory is named after its plugin. `development/` contains shared developer tooling and code, not a plugin.

```bash
pnpm install
pnpm -r build
pnpm -r test
pnpm lint
pnpm --filter <name> build
pnpm --filter <name> test
claude plugin validate <name>/plugin
```

`pnpm lint` includes the workspace type check. Use a package's own scripts for targeted linting or tests where available.

## Plugin development

- Handwritten modules use TypeScript. Build output such as `.mjs` files and `plugin/hooks/*.js` is generated; never edit files under `plugin/` by hand. Change sources, assets, templates, or build configuration and rebuild.
- Plugin runtime code uses Node built-ins only, except explicitly bundled third-party packages.
- Use `src/mod/register.ts` for function-hook modules, `src/hooks/` for command-hook scripts, `src/bin/` for executable and MCP entry points, `src/skills/` for skill scripts, `assets/` for shipped documentation, and `src/types/` for shipped TypeScript contracts.
- Keep `$` and hook registration calls in the mod entry. Pass closures or plain data to `$`-free helpers; do not pass the mods API into imported modules.
- Validate tool inputs at runtime. Await permission-checked calls inside the hook that makes them. Do not weaken existing permission decisions. Log handled failures; do not add empty catches.
- Keep modules focused and within lint limits. Do not use `oxlint-disable` to bypass design or size rules.
- Tests import source, not generated `plugin/` output. Keep unit tests beside their modules, share test fakes under `test/support/`, and run the relevant package tests after changes.
- Keep plugin descriptions in `package.json` concise, user-facing, in English, and about the capability rather than implementation details.
- Dependency versions belong in the workspace catalog; package manifests use `catalog:` entries.
- A change to a plugin's build inputs requires a version bump in that plugin's `package.json` in the same change. The CI scripts define build inputs and release behavior. Tests, developer instructions, and other non-build files do not require a plugin version bump.

## Hooks, files, and MCP

- A module listed as a mods entry is the only module that may use `$`. Avoid bare `$.<noun>` values and dynamic `import()` in mod code.
- Treat hook and tool inputs as untrusted. A hook-served tool failure should use the repository's established deny response, not a success-shaped fallback.
- Permission-checked calls from a mod must be awaited inside a running hook. Handle failures explicitly and preserve the host's permission verdict.
- Hook behavior that depends on Claude Code itself should be verified with the `live-verify` skill when unit tests cannot demonstrate it.
- When reading or writing user files, resolve and re-check paths immediately before writes; account for symlinks, exclusions, and changes between reads and writes.
- MCP servers normally support both protocol eras (`initialize` and `server/discover`) and declare task support only when needed. A plugin's `AGENTS.md` documents any deliberate exception.
- Keep generated files, caches, and temporary artifacts out of commits.

## Skills

- Use `$ARGUMENTS` when a skill needs the full argument string; a named argument receives only the first word.
- In `claude -p`, `AskUserQuestion` is disabled. Do not rely on an interactive skill flow in a headless run.
- `Glob` may return at most 100 files. Use `git ls-files` or `find` when complete enumeration is required.
- Read a destination before asking Claude Code's `Write` tool to overwrite it.

## Tests and commits

- Add focused tests for behavior changed or introduced. Regression tests must fail without the fix and cover relevant boundaries.
- Do not add a `Co-authored-by:` trailer or a `Generated with` footer to commit messages.
