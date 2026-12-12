import { fileURLToPath, URL } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      { find: "@shared", replacement: fileURLToPath(new URL("./development/shared/src", import.meta.url)) },
    ],
  },
  test: { exclude: [...configDefaults.exclude, "**/claude-tests/**", "cc-knowledge/src/mod/register.test.ts", "decide/src/mod/register.test.ts", "smart-compact/src/mod/register.test.ts", "dprint/src/mod/register.test.ts", "graphmind-helper/src/mod/register.test.ts", "github-issue-system/src/mod/register.test.ts", "jevfort/src/mod/cache/countdown.test.ts", "jevfort/src/mod/candidates.test.ts", "jevfort/src/mod/effort-fixture.test.ts", "jevfort/src/mod/jev.test.ts", "jevfort/src/mod/phase3.test.ts", "jevfort/src/mod/policy.test.ts", "jevfort/src/mod/register.test.ts", "graphmind-helper/src/mod/recall.test.ts", "statusbar/src/mod/register.test.ts", "taskflow/src/mod/register.test.ts", "universal-lint/src/mod/register.test.ts"] },
});
