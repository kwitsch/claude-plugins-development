---
paths:
  - "tests/**"
---

# Tests

- The root vitest alias resolves `./vendor/index.js` to the built `plugin/mcp/vendor/index.mjs`: run `pnpm --filter universal-format build` once after a vendor change.
- Process tests use the hermetic harness `tests/support/mcp.ts`: sandbox HOME, a PATH with only `bash`, `node`, `cat` plus recording stubs, and a `.git` above them that ends every upward walk. No real formatter, no network.
- `tests/support/plugin.ts` gives in-process `formatPre`; importing it points HOME at a temp dir (the handler reads user settings and appends `~/.local/bin` to PATH). A unit test that touches PATH or the handler imports it.
- The PATH answer per tool is cached for the life of a process: a test that needs another PATH for the same tool starts a new server; in-process, only one file probes a given tool with stubs.
- `dprint-gate.test.ts` goes through the spawned server because HOME anchors the user settings.
- Config-cache tests probe `semi` on a `.mjs` file, never a JSON/YAML `printWidth` (the printWidth guard re-reads the disk on every call and would pass for the wrong reason).
- The tests assume no `.git` entry, no prettier config and no dprint config above `os.tmpdir()`.
