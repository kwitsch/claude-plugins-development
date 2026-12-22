# jevfort

- Jev requests go through jev-api's `request` tool. jevfort must not make network requests or read Jev endpoint credentials itself.
- jev-api's request tool and widget-space's widget registration are cross-plugin contracts; preserve their names and input shapes or update the consumers together.
- Keep the function-hook entry as the only module that uses `$` or registers hooks. Other mod modules use closure-based I/O.
- `routing: false` disables effort routing and its toolbar widgets; `stepEffort` enables per-step effort estimates and remains off by default.
- The cut points and thresholds (`EFFORT_CUTS`, `STEP_EFFORT_CUTS`, `MECHANICAL_FROM`, `SINGLE_ACTION`) belong to one Jev model. Run `pnpm --filter jevfort calibrate --quick` (under a minute, needs the Jev variables of jev-api) when the endpoint's model may have changed or a question text changes; it exits 1 when the shipped cuts no longer fit. Then run it with `--write` (about one minute), copy the best cuts into `src/mod/effort/effort.ts` and release. Label new corpus entries before scoring them.
