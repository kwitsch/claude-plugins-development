import { pluginConfig } from "@kwitsch/tsdown-preset-claude-code";
import type { PresetOptions } from "@kwitsch/tsdown-preset-claude-code";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";

const pkg: unknown = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8"));
const claudePlugin: PresetOptions["manifest"] = typeof pkg === "object" && pkg !== null && "claudePlugin" in pkg && typeof pkg.claudePlugin === "object" && pkg.claudePlugin !== null ? pkg.claudePlugin : undefined;

const require = createRequire(import.meta.url);
const java = require.resolve("prettier-plugin-java");

export default await pluginConfig({
  hooksTemplate: "hooks.template.json",
  mcpTemplate: "mcp.template.json",
  scripts: { skills: { "universal-format": ["src/skills/universal-format/format-files.ts"] } },
  bundles: { "mcp/vendor": "src/mcp/vendor/index.ts" },
  files: {
    "mcp/vendor/web-tree-sitter.wasm": createRequire(java).resolve("web-tree-sitter/web-tree-sitter.wasm"),
    "mcp/vendor/tree-sitter-java_orchard.wasm": path.join(path.dirname(java), "tree-sitter-java_orchard.wasm"),
    "mcp/main.wasm": createRequire(require.resolve("prettier-plugin-sh")).resolve("sh-syntax/main.wasm"),
  },
  manifest: claudePlugin,
  overrides: {
    alias: { "@shared": fileURLToPath(new URL("../development/shared/src", import.meta.url)) },
  },
});
