---
paths:
  - "tests/**"
---

# Tests

Repository rules apply (`hook-tests.md`). Specific to this plugin:

- The hook's tests (`claude-tests/`) run unchanged on the source and on the built `register.js`.
- Scripts that call `claude` or `curl`, `pnpm` run on an isolated PATH of symlinks plus a bash stub; nothing touches the network or the real HOME.
- `tests/update-cc-references.test.ts` spawns the project skill's `refresh.ts` from the repository root (dev tooling, not shipped).
- No test pins a version number: the version is released by `update-cc-references` and by hand.
