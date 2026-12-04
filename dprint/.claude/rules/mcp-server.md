---
paths:
  - "src/mcp/**"
  - "src/hooks/watch-paths.ts"
  - "plugin/mcp/**"
  - "plugin/hooks/watch-paths.mjs"
  - "mcp.template.json"
  - "tests/mcp-*.test.ts"
---

# dprint-hooks MCP server

Limits, timeouts, retry delays and git/dprint arguments are named constants or comments in the sources; this rule records behaviour and constraints only.

## Constraints

- Every failure returns `{}` (fail open), including a diff above the size guard.
- `hooks/watch-paths.ts` and `watch-list.ts` must not import `server.ts` (`watch-list.ts` not `format.ts` either): `watch-paths` runs as its own `command` hook (SessionStart `mcp_tool` hooks are skipped while the server connects).
- Scope never uses `process.cwd()`.
- Every hook in `hooks.template.json` carries an English `statusMessage` (`dprint: <what the hook does>`), pinned by `mcp-server.test.ts`: the person sees why a turn waits.
- Needs dprint >= 0.50.
- The config's `excludes` are not evaluated here: `dprint lsp` returns no edits for an excluded file.
- dprint strips a UTF-8 BOM, so a formatted file loses it. The decoder keeps the BOM (`ignoreBOM`) only so its digest agrees with `fileWritten`'s.
- Every tool in `tools/list` carries `HOOK_ONLY_META` (`ui.visibility: ["app"]`; a plugin cannot ship a deny rule, and the docs name the field only for cloud sessions, so `mcp-server.test.ts` pins it).
- Dual-era (`.claude/rules/mcp-dual-era.md`), no tasks (every tool is a short hook call).
- `notifications/cancelled`: handlers get the `AbortSignal` as second argument (`formatOnDisk` checks it also after the slot wait). A format already sent to `dprint lsp` runs on until the LSP answers or times out.

## Behaviour

- `lsp.ts`: one lazily spawned `dprint lsp` child per cwd. A request timeout puts that document in a cooldown (fails at once); `close()` makes later formats fail instead of spawning; after dprint was not found, `findDprint` is retried only after a pause.
- `watch-paths`: lists the cwd's files, filters through `inScope`, prints `hookSpecificOutput.watchPaths`; above `WATCH_LIMIT` nothing is watched. Opt-in `DPRINT_WATCH_DIRECTORIES=1` watches directories instead (no lost watches, new files seen, but every event below them).
- Scope: `scopeOf` (effective cwd: per session/agent override, else payload `cwd`) and `inScope` (real path strictly inside the real cwd, not excluded, not inside `scratchpad_dir`; dangling links rejected); universal-format's path exclusions apply. The least recently used `DprintLsp` is disposed past the child cap.
- `fileWritten` records Edit/Write content per real path, as a digest, only where a config exists.
- `fileChanged` formats a watched file whole on disk unless it is out of scope, oversized, has a lone CR or mixed line endings (pure CRLF is formatted on its LF view), equals the recorded content, is gitignored, or is tracked and unchanged against the index. One `git status` decides (`!!` or empty output skips; a git failure means format). Before it, an `index.lock` in the file's git dir is waited for (bounded), and while `MERGE_HEAD`, `rebase-merge` or `rebase-apply` exists, unmerged and staged-only files are skipped. Events run bounded-parallel, a bounded number queue, the rest are dropped with a stderr line.
- `formatPre`: config gate first (no `dprint lsp` spawn without a config in the effective cwd or an ancestor), then the size guard, then `git check-ignore`. Whole-file `formatting` of the resulting text.
- `lineDiff`/`trimToEdit`: keep only hunks touching the edit, widen `old_string` until it is unique. Accepted only if the trimmed file formats like the intended edit; skipped when the trim reproduces dprint's output, else one extra whole-document `formatting`. CRLF files are trimmed on their LF view.
- `formatOnDisk` is shared by `fileChanged` (queues the file for `drainNotices`) and `bashFinished` (reports directly, so the Bash result is not stale). `bashFinished` formats every file of the cached watch list whose mtime is after the Bash start minus a slack; on slow file systems the slack is wider and only files `git status` reports are stat-ed. The digest in `written` makes the later FileChanged a no-op. FileChanged, `file_written` and `drain_notices` are keyed by `overrideKey`, the Bash start by `bashKey` (plus `tool_use_id`).
