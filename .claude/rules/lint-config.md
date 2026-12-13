---
paths:
  - "vitest.config.mts"
  - "tsconfig*.json"
  - "oxlint.config.ts"
  - "**/package.json"
  - ".claude/settings.json"
---

# Rule: workspace lint, type check and vitest config

- `pnpm lint` is also the type check: oxlint with `options.typeAware` + `options.typeCheck` (tsgolint) over the root `tsconfig.json` solution (`tsconfig.src.json` fully strict, `tsconfig.tests.json` relaxed; both extend `tsconfig.base.json`). No `tsc`, no `typecheck` script, no per-plugin tsconfig; `@types/node` is a root devDependency. `@shared/*` is mapped in `tsconfig.base.json` and aliased in `vitest.config.mts`; keep the two in step.
- `claude-code` and its subpaths are typed by the vitest kit's shipped declaration (`node_modules/@kwitsch/vitest-plugin-claude-code-mod/dist/claude-code.d.ts`, the kit is a root devDependency for this), included in `tsconfig.src.json` and `tsconfig.tests.json`; the repo keeps no copy of its own, so new Claude Code APIs type-check once a kit release ships them. Root Oxlint excludes `claude-tests/**` because the generated `claude-code/testing` contract is not compatible with the repository's Vitest-adapter fixtures, plus the Vitest-only registrar fakes in `src/mod`: taskflow's `abandoned.test.ts` and `own-call-check.test.ts`, jevfort's `own-call-check.test.ts` and widget-space's `set-call.test.ts` that intentionally do not model the generated `On` overload. Their Vitest and `test:plugin` runs still execute. `vitest.config.mts` excludes `**/claude-tests/**` and `cc-knowledge/src/mod/register.test.ts`, `decide/src/mod/register.test.ts`, `smart-compact/src/mod/register.test.ts`, `dprint/src/mod/register.test.ts`, `graphmind-helper/src/mod/{register,recall}.test.ts`, jevfort's kit tests (`src/mod/register.test.ts`, `candidates`, `effort-fixture`, `jev`, `phase3`, `policy`, `cache/countdown`), `statusbar/src/mod/register.test.ts` and `taskflow/src/mod/register.test.ts`, `universal-lint/src/mod/register.test.ts` and `widget-space/src/mod/register.test.ts` (the plugin's own `vitest.config.ts` runs those).
- Every package's `test` script is `vitest run --config "$(git rev-parse --show-toplevel)/vitest.config.mts"` (vitest does not search parent dirs for a config).
- Tooling (`oxlint`, `oxlint-tsgolint`, `vitest`, `@types/node`) is a root devDependency only; the build (`@kwitsch/tsdown-preset-claude-code`, `tsdown`) is a devDependency of each plugin.
- `oxlint.config.ts` extends `@cloudflare/oxlint-config` and the `@interfere/landmines` `all` preset. Rules that fire on existing code sit in its `debt` block set to `off`: fix a rule's findings, then delete its line.
- Every external dependency version is exact and lives only in the `catalog:` of `pnpm-workspace.yaml`; `package.json` files say `"catalog:"` and never a version. Add a new dependency to the catalog first.
- `packageManager` stays `pnpm@11.20.0`: pnpm 12 made a dprint MCP-server test fail on every CI run while it passed on pnpm 11 (cause not found; that test no longer exists, so re-check before moving to pnpm 12).
