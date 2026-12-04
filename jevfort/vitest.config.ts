// jevfort's own vitest config: the claude-code/testing alias for the mod tests in claude-tests/ (which also run under
// `claude plugin test`), with the manifest's `userConfig` defaults as the mod's options (package.json declares them under
// `claudePlugin`, which the plugin does not read), and the size rule off: register.ts exceeds 65536 code units with comments, the built bundle does not. Not the root vitest.config.mts: it excludes claude-tests/.
import claudeCodeMod from "@kwitsch/vitest-plugin-claude-code-mod";
import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

/** The manifest's `userConfig` entries of package.json. */
const { userConfig } = (JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { claudePlugin: { userConfig: Record<string, { default: unknown }> } }).claudePlugin;

export default defineConfig({
  plugins: [claudeCodeMod({ mod: "./src/hooks/register.ts", portable: "error", strictSandbox: { size: false }, userConfig: Object.fromEntries(Object.entries(userConfig).map(([k, v]) => [k, v.default])) })],
});
