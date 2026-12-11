import { fileURLToPath, URL } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      { find: "@shared", replacement: fileURLToPath(new URL("./development/shared/src", import.meta.url)) },
    ],
  },
  test: { exclude: [...configDefaults.exclude, "**/claude-tests/**", "cc-knowledge/src/mod/register.test.ts", "decide/src/mod/register.test.ts", "dprint/src/mod/register.test.ts", "graphmind-helper/src/mod/register.test.ts", "graphmind-helper/src/mod/recall.test.ts", "statusbar/src/mod/register.test.ts", "taskflow/src/mod/register.test.ts", "universal-lint/src/mod/register.test.ts"] },
});
