# development/

Shared developer tooling, no plugin. Not versioned or released.

- `scripts/`: `check-plugin-layout.ts` (allowlist of what `plugin/` may hold, run by CI after each plugin build), `plugin-test.ts` (runs a mod's `claude-tests/` under `claude plugin test`), tests of the `.github/scripts/*.sh` helpers (`pnpm --filter build-scripts test`).
- `shared/src/`: code several plugins import as `@shared/<name>.js`, inlined by the build, never shipped as `plugin/shared/`. A change there changes each `@shared` consumer's build: CI demands each consumer's version bump.
