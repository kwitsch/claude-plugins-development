---
paths:
  - "test/**"
---

# Tests

Repository rules apply (`hook-tests.md`). Specific to this plugin:

- The hook's tests are `src/mod/register.test.ts` and `src/mod/reroute.test.ts`, run by vitest only (plugin standard, `plugin-standard.md`); the root `vitest.config.mts` excludes the kit-only `register.test.ts`.
- Scripts that call `claude` or `curl`, `pnpm` run on an isolated PATH of symlinks plus a bash stub; nothing touches the network or the real HOME.
- `test/update-cc-references.test.ts` spawns the project skill's `refresh.ts` from the repository root (dev tooling, not shipped).
- No test pins a version number: the version is released by `update-cc-references` and by hand.
