---
paths:
  - "src/skills/dprint/**"
  - "assets/skills/dprint/**"
  - "tests/{check-dprint,scan-plugins,run-dprint,skill}.test.ts"
  - "assets/README.md"
---

# dprint skill scripts

## Resolution

- `findDprint` (`find-dprint.ts`, async): `PATH`, then `$DPRINT_INSTALL/bin` (default `~/.dprint/bin`, the installer's target), then `npx --yes dprint` (async probe, a
  failure re-probed after 30 s). `dprintArgv` builds the spawn arguments from the returned argv prefix.
- `findConfig` (`find-config.ts`): first of `CONFIG_NAMES` in a directory or its ancestors, never above the
  git/worktree root (nearest dir holding `.git`). Used by `run-dprint`, `scan-plugins` and the `mcp/` modules.

## Changing `MIN_VERSION`

Defined only in `check-dprint.ts`. Edit it there, update the "Minimum dprint version" line in `assets/README.md`, rebuild,
and change the inlined copy in `src/hooks/probe.ts` too (`tests/notice.test.ts` fails while the two differ). Tests
read the value from the `.ts` source (the built script is minified).

## Refreshing `dprint-plugins.json`

1. Regenerate `plugins` from the `latest` array of `https://plugins.dprint.dev/info.json`, keeping registry order
   (it is the candidate preference order):
   - `id`: the URL path between `https://plugins.dprint.dev/` and `-<version>` (the name `dprint config add` accepts)
   - `npm`: the registry's `npm.name`; omit the key when there is none
   - `extensions`: the registry's `fileExtensions`, lower-cased, deduplicated, without a leading dot; drop dotted
     entries (for example `component.html`)
   - `fileNames`: the registry's `fileNames` verbatim; omit the key when there are none
   - skip entries with neither extensions nor file names (`exec`-only)
   - store no versions or URLs
2. Update `snapshot` to the refresh date (`YYYY-MM-DD`).
3. Run `pnpm --filter dprint test`.
