// cc-knowledge's own vitest config: the claude-code/testing alias for the mod tests in claude-tests/ (which also run under
// `claude plugin test`) (the root vitest.config.mts is not reused: it excludes claude-tests/).
import claudeCodeMod from "@kwitsch/vitest-plugin-claude-code-mod";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [claudeCodeMod({ mod: "./src/hooks/register.ts", portable: "error" })],
});
