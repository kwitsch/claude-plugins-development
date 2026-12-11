---
paths:
  - "src/mod/**"
  - "test/**"
  - "hooks.template.json"
---

# notice (function-hooks toast)

A function-hooks module (early-access API): a toast when the working directory has a dprint config but dprint cannot run.

## Constraints

- State belongs in `register()`, never at module level.
- The mod imports nothing from the skill scripts. `src/mod/probe.ts` inlines copies of `CONFIG_NAMES`, `MIN_VERSION` and check-dprint's `dprint X.Y.Z` regex; `src/mod/probe.test.ts` fails when a copy drifts, so change both places. The mod tests import `CONFIG_NAMES` from `probe.ts`.
- Only `register.ts` touches `$`: `ioOf($)` turns it into a `NoticeIo` (`types.ts`) of closures, and `probe.ts` takes that. The engine's static check wants `$.env.get` with a literal name, so `NoticeIo` has `home`/`pathVar`/`install`, not a generic `env(name)`.
- The engine's static check wants hooks as named function literals declared in the entry (a top-level helper cannot hold the state), so the entry's hooks are thin and call `afterSessionCwd`/`afterBash` in `probe.ts`.
- The detached check and a failed probe leave a debug line (`the dprint notice failed open: ...`, `the dprint probe failed: ...`); no catch is empty.
- Hook no `classic.*` event: a managed org's `cc-plugin-sec-default` passes them over user-tier plugins.
- Read time through `$.clock.now()` (`clockNow`), never `Date.now()`: mod tests cannot move it.

## When it checks

- `session.start`, `tool.call` for `Bash` (only when `$.session.cwd()` differs from `NoticeState.lastDir`; skipped without any `$` call after a successful probe) and for `EnterWorktree`/`ExitWorktree`; the event runs first, then the check runs detached (errors become a debug line).
- Resulting cwd: the worktree tool result's `worktreePath`/`restoredCwd`, else `$.session.cwd()`. It and its ancestors (up to the dir holding `.git`) are searched for `CONFIG_NAMES`. No config: silent, nothing spawned.

## Probe (why it differs from `findDprint`)

The notice judges the one dprint `findDprint` would pick, with `$.process.run`:

- The first `<abs PATH entry>/dprint` that exists (relative entries skipped, a weaker check than `findDprint`'s executable-file test), else `$DPRINT_INSTALL/bin/dprint` (default `$HOME/.dprint/bin/dprint`) if it exists, else `npx --no --prefer-offline -- dprint --version`.
- npx uses the cached package only: this runs unprompted, so it never downloads. `--prefer-offline` so a name-only spec is not checked against the registry's latest, which fails offline or after a release.
- Only the pick is run, never a later candidate, so a broken PATH dprint toasts even when `~/.dprint/bin` works (`findDprint` would fail on it too).
- Each probe runs in `cwd` HOME (else, or when missing, `/`), never in the project, whose `node_modules/.bin` npx would prefer; 10 s timeout.

## Verdict and toast

- Usable = exit 0, stdout matching check-dprint's regex and X.Y.Z >= the inlined `MIN_VERSION` (a prerelease of it sorts below).
- The toast names the cause (not installed, could not start or over 10 s, exited N, no dprint version, too old). The npx leg reads a non-zero exit as not installed (`npx --no` exits 1 when nothing is cached). `judge` returns `{ kind, text }`, so no logic depends on the wording.
- A success is cached for the module's life, a failure for 30 s (separate from the MCP server's `findDprint` cache). Only an unusable pick toasts (`timeoutMs: 15000`), at most once per 15 s overall (the cause is machine-wide).
