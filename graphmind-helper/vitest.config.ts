// graphmind-helper's own vitest config: the claude-code/testing alias for the mod tests in claude-tests/ (which also run
// under `claude plugin test`), beside the workspace's `@shared` alias and timeout (the root vitest.config.mts, not reused:
// it excludes claude-tests/).
import claudeCodeMod from "@kwitsch/vitest-plugin-claude-code-mod";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [claudeCodeMod({ mod: "./src/hooks/register.ts", portable: "error" })],
  resolve: { alias: [{ find: "@shared", replacement: fileURLToPath(new URL("../development/shared/src", import.meta.url)) }] },
  test: { testTimeout: 30_000 },
});
