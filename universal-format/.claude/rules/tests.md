---
paths:
  - "tests/**"
---

# Tests

- `tests/support/plugin.ts` gives in-process `formatPre`; importing it points HOME at a temp dir (the handler reads user settings and appends `~/.local/bin` to PATH). A unit test that touches PATH or the handler imports it.
- Config-cache tests probe `semi` on a `.mjs` file, never a JSON/YAML `printWidth` (the printWidth guard re-reads the disk on every call and would pass for the wrong reason).
- The tests assume no `.git` entry, no prettier config and no dprint config above `os.tmpdir()`.
