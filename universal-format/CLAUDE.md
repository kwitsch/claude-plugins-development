# universal-format

Formats the content of every `Write` and `Edit` before it lands: one PreToolUse `mcp_tool` hook calls the tool `format_pre` of the plugin's MCP server `universal-format-hooks`, which hands the formatted content back as `updatedInput`. Prettier languages go through the bundled prettier in-process, Kotlin, Python, Go and Rust through the first CLI formatter on PATH, fed on stdin. Nothing runs after the write.

Path-scoped rules in `.claude/rules/`: `hooks-and-server.md` (hook, server, handler), `vendor-build.md` (vendored prettier bundle), `skill-driver.md` (skill `universal-format`), `tests.md`. Most odd-looking behaviour is deliberate; read the rule before "fixing" it.

## No `userConfig` (deliberate, permanent)

`package.json` has `"claudePlugin": {}`: the hook is the whole plugin, so disabling it equals uninstalling it. The opt-outs are `.prettierignore` for the prettier languages and not installing the tool for a CLI language. The dprint deferral is detected at runtime, not a toggle. `tests/manifest.test.ts` asserts that no `userConfig` exists.
