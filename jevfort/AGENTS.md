# jevfort

- Jev requests go through jev-api's `request` tool. jevfort must not make network requests or read Jev endpoint credentials itself.
- jev-api's request tool and widget-space's widget registration are cross-plugin contracts; preserve their names and input shapes or update the consumers together.
- Keep the function-hook entry as the only module that uses `$` or registers hooks. Other mod modules use closure-based I/O.
- `routing: false` disables effort routing and its toolbar widgets; `stepEffort` enables per-step effort estimates and remains off by default.
