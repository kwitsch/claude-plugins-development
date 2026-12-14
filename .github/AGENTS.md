# GitHub workflows and scripts

- `.github/scripts/changed-plugins.sh` discovers changed plugin directories; keep it independent of the git-ignored `plugin/` build output.
- Pull requests test each affected plugin with its lint script when present, build, tests, and the plugin layout check. Shared-source changes also test each consumer.
- For changes to a plugin's build inputs, bump that plugin's version in the same PR. Dependabot is exempt from the PR version check; a later version bump releases accumulated build-input changes.
- Release and sync workflows publish a plugin only when both its build inputs and version change. Keep release tags and workspace versions consistent.
- `changed-plugins` is the required status check on `main`; do not rename it.
- Keep retry handling in the sync workflow so concurrent plugin releases do not lose updates.
