# statusbar

Mod-only plugin: every hook and every `$` use is in `src/hooks/register.ts`; `src/hooks/line.ts` is pure (`statusLine`, a 1:1 port of the user's `statusline-command.sh`; `gitBranch`, the `git -C <cwd>` lookup through `$.fs`). No bin, MCP server, cache file, settings access or `userConfig`.

## Constraints

- `statusLine` stays identical to the script's output: glyphs, `\x1b[0;3Xm` / `\x1b[0m` codes, thresholds, `" | "`, round half to even; any change needs a row in `src/hooks/line.test.ts`.
- The `ui.render` hook (`{ component: "StatusLine" }`) makes no `$` call: `next(e)` unchanged until the first line exists, then `next` with only `props.text` replaced. No own tree, no append, no `$.ui.status`.
- The 10 s `$.clock.every(10_000, ...)` timer is armed only in `session.start`, after cancelling the previous one.
- `gitBranch` gets closures over `$.fs.exists` / `$.fs.read`, never `$.fs` itself (the engine rejects a bare `$.<noun>` value).
- Every `$` call after `next` is caught; `refresh` keeps the last line on failure and skips while one runs (`busy`). No `$.process.run`, `$.tool.call` or `$.http.fetch`.
- Mod tests (`claude-tests/register.test.ts`) run on the source and, with the same names, on the built plugin; constraints: `.claude/rules/hook-tests.md` (root).
