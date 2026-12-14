# dprint

- The `format_pre` hook formats `Write` and `Edit` inputs before they are applied. Keep formatting fail-open and do not add post-write formatting hooks.
- Keep dprint config discovery scoped to the request's effective working directory; do not use `process.cwd()` as a substitute.
- `MIN_VERSION` is defined in `src/skills/dprint/check-dprint.ts` and copied into the mod probe. Keep the source, probe test, and user-facing minimum-version text in `assets/README.md` synchronized.
- `assets/skills/dprint/dprint-plugins.json` is registry-derived data. Preserve registry preference order and omit package versions and registry URLs.
- Keep hook-input types generated from the hook template; do not edit generated declarations directly.
