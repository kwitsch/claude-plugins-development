import claudeCodeMod from "@kwitsch/vitest-plugin-claude-code-mod";
import { defineConfig } from "vitest/config";

// The mod tests (claude-tests/*.test.ts) run on src/hooks/register.ts through the plugin (the same file runs on the built plugin/
// under `claude plugin test`), beside the process and unit tests in tests/. The root vitest.config.mts is not reused: it excludes claude-tests/.
export default defineConfig({
  plugins: [claudeCodeMod({ mod: "./src/hooks/register.ts", portable: "error" })],
  test: { testTimeout: 30_000 },
});
