# universal-format

- Format `Write` and `Edit` inputs before they are applied; do not add post-write hooks or modify files directly from the MCP handler.
- Use the bundled Prettier for Prettier-supported languages and the selected CLI formatter for the supported CLI languages. Do not resolve a project or PATH-installed Prettier.
- Formatter guard failures and errors fail open. Keep the dprint deferral and per-project ignore/config behavior intact.
- The Prettier packages are vendored build inputs. Keep their versions aligned and the bundle reproducible.
- This plugin has no `userConfig` toggle; its hook is the plugin's behavior.
