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
- `claude-code/testing` resolves through `tsconfig.tests.json` `paths` to the types of an installed `@kwitsch/vitest-plugin-claude-code-mod`; `vitest.config.mts` excludes `**/claude-tests/**` (the plugin's own `vitest.config.ts` runs those).
- Every package's `test` script is `vitest run --config "$(git rev-parse --show-toplevel)/vitest.config.mts"` (vitest does not search parent dirs for a config).
- Tooling (`oxlint`, `oxlint-tsgolint`, `vitest`, `@types/node`) is a root devDependency only; the build (`@kwitsch/tsdown-preset-claude-code`, `tsdown`) is a devDependency of each plugin.
- `oxlint.config.ts` extends `@cloudflare/oxlint-config` and the `@interfere/landmines` `all` preset. Rules that fire on existing code sit in its `debt` block set to `off`: fix a rule's findings, then delete its line. Re-enabling `landmines/no-comments` needs `tsdoc.md` changed first (it requires TSDoc on every symbol).
- External dependency versions are exact; shared ones live in the `catalog:` of `pnpm-workspace.yaml` and packages reference them as `catalog:`. `oxlint` is pinned exactly at the root. `@kwitsch/vitest-plugin-claude-code-mod` is pinned per plugin (plugins run different versions).
- `packageManager` stays `pnpm@11.20.0`: with pnpm 12 `dprint/tests/mcp-server.test.ts` "bash_started starts the (slow) watch-list read" fails on every CI run while it passes locally and on pnpm 11; cause not found.
