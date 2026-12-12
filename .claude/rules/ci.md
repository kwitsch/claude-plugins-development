---
paths:
  - ".github/**"
---

# Rule: CI workflows

PR (`.github/workflows/pr.yml`), on every PR (no `paths-ignore`: a `development/**` change gets the `changed-plugins` status too and is tested):

- Plugin dirs: one whose `package.json` has a `claudePlugin` key, checked by `.github/scripts/is-plugin.sh` (also used by release.yml and sync.yml), so detection does not depend on the git-ignored `plugin/`. `.github/scripts/changed-plugins.sh <from> <to>` lists the changed ones (pr.yml and release.yml), plus every `@shared` plugin when `development/shared/src/` changed.
- For PRs into `main`, per changed plugin dir: `.github/scripts/ships.sh` classifies the change (`ship`, `content`, `version`, `none`); `content` without a version bump fails, `version` alone only warns (`.github/scripts/ships-notice.sh` words the annotations for both workflows). Release tags and syncs a plugin only on `ship` and checks that itself. A version bump also counts the inputs changed since the previous release tag, so a change merged without a bump ships with the next bump.
- Per tested plugin: `pnpm --filter <name> lint` (only if the plugin defines a `lint` script), `build`, `test` must pass, then `development/scripts/check-plugin-layout.ts` (the allowlist of what `plugin/` may ship) on the fresh build.
- Job `changed-plugins` is the required status check on `main` via branch protection in GitHub settings (see root `CLAUDE.md`).

Dependabot (`.github/dependabot.yml`, `.github/workflows/dependabot-automerge.yml`): weekly (Monday, Europe/Berlin) npm (pnpm workspace incl. the `catalog:`) and github-actions updates, grouped (`lint`: oxlint, tsgolint and the rule presets; `claude-code-plugin-tooling`: tsdown and `@kwitsch/*`; `test`: vitest, `@types/node`; one group for all actions), 3 days cooldown except `@kwitsch/*`; only rolldown is ignored (bumped by hand). Vendored bundles (universal-format's prettier packages, jev-api's `ai`, `ai-sdk-provider-claude-code`, `@ai-sdk/typesafe-ai`, `zod`, `@modelcontextprotocol/server`) are updated by Dependabot like any other dependency. Every update except a major one (patch, minor, pin/digest) gets auto-merge (squash) once `changed-plugins` is green; major updates need a manual merge. Dependabot PRs skip the version-bump check; the next version bump of that plugin ships the changed build.

Release (`.github/workflows/release.yml`): On push to `main`, tag the pushed commit `<name>-<version>` for each plugin dir for which `ships.sh` prints `ship`, then run Sync for every changed plugin's tag (a tag that already exists is not re-created but is still synced, which makes re-runs idempotent).

Sync (`.github/workflows/sync.yml`): On tag push `<name>-<version>` or when called by Release: the tag's commit must be an ancestor of `origin/main`; build+test that plugin in the job and run the layout check; then replace `plugins/<name>` in kwitsch/claude-plugins with the built `<name>/plugin/` and push that commit straight to its `main` (`RELEASE_TOKEN`, an admin PAT), where `tag-on-version-bump.yml` tags `<name>-<version>`. Release runs one sync per plugin in parallel, so a push rejected because another sync landed first is rebased and retried (up to 5 times); never drop that loop.
