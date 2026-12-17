# Shared development tooling

`development/` contains repository tooling, not a plugin.

- `scripts/check-plugin-layout.ts` validates the contents of generated `plugin/` output.
- `shared/src/` modules are inlined into importing plugins and are not shipped separately. A behavior change there affects every plugin consumer and requires version bumps for consumers when it changes their build inputs.
- Tests for shared tooling and `.github/scripts/` helpers live under `development/scripts/test/`.
