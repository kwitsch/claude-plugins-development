import claudeCodeMod from "@kwitsch/vitest-plugin-claude-code-mod";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [claudeCodeMod({ mod: "./src/hooks/register.ts", portable: "error" })],
  resolve: { alias: [{ find: "@shared", replacement: fileURLToPath(new URL("../development/shared/src", import.meta.url)) }] },
});
