# universal-lint

- Linting is read-only: never pass autofix/write flags or modify the checked project. JSON is intentionally excluded.
- Fail open on guard failures, missing tools, and linter errors. Findings are delivered through the hook/server contract, not by changing files.
- The lint core is shared by the hook, MCP server, and skill driver. Shared modules must not start work at import; keep each executable entry point separate.
- TypeScript checks use the nearest project `tsconfig.json` when applicable. Keep this behavior separate from per-file lint selection.
- This plugin has no `userConfig` toggle.
