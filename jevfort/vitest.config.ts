import claudeCodeMod from "@kwitsch/vitest-plugin-claude-code-mod";
import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

const { userConfig } = (JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { claudePlugin: { userConfig: Record<string, { default: unknown }> } }).claudePlugin;

export default defineConfig({
  plugins: [claudeCodeMod({ mod: "./src/hooks/register.ts", portable: "error", strictSandbox: { size: false }, userConfig: Object.fromEntries(Object.entries(userConfig).map(([k, v]) => [k, v.default])) })],
});
