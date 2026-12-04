import claudeCodeMod from "@kwitsch/vitest-plugin-claude-code-mod";
import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

const pkg: unknown = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const manifest = typeof pkg === "object" && pkg !== null && "claudePlugin" in pkg ? pkg.claudePlugin : undefined;
const userConfig = typeof manifest === "object" && manifest !== null && "userConfig" in manifest ? manifest.userConfig : undefined;
const defaults = Object.fromEntries(Object.entries(typeof userConfig === "object" && userConfig !== null ? userConfig : {}).map(([k, v]: [string, unknown]) => [k, typeof v === "object" && v !== null && "default" in v ? v.default : undefined]));

export default defineConfig({
  plugins: [claudeCodeMod({ mod: "./src/hooks/register.ts", portable: "error", strictSandbox: { size: false }, userConfig: defaults })],
});
