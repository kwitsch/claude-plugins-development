# jevfort

- Jev requests go through jev-api's `request` tool. jevfort must not make network requests or read Jev endpoint credentials itself.
- jev-api's request tool and widget-space's widget registration are cross-plugin contracts; preserve their names and input shapes or update the consumers together.
- Keep the function-hook entry as the only module that uses `$` or registers hooks. Other mod modules use closure-based I/O.
- `routing: false` disables effort routing and its toolbar widgets; `stepEffort` enables per-step effort estimates and remains off by default.
- Cut points and thresholds belong to one model; `src/mod/effort/profiles.ts` holds one entry per model name that jev-api reports. For a new model run `pnpm --filter jevfort calibrate --write` against it (about one minute, needs the Jev variables of jev-api), add an entry from its output and check in the recorded fixture. Never change another model's entry for it.
- `calibrate --quick` exits 1 when the model behind the endpoint has no entry or its entry no longer fits. Run it when a question text changes, too: that invalidates every entry. Label new corpus entries before scoring them.
