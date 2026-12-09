import { pluginConfig } from "@kwitsch/tsdown-preset-claude-code";
import type { PresetOptions } from "@kwitsch/tsdown-preset-claude-code";
import { readFileSync } from "node:fs";
import { URL } from "node:url";

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- package.json is read at build time and its claudePlugin block is the manifest by construction
const { claudePlugin } = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as { claudePlugin: PresetOptions["manifest"] };

export default await pluginConfig({
  mcpTemplate: "mcp.template.json",
  bundles: { "mcp/vendor": "src/mcp/vendor.ts" },
  manifest: claudePlugin,
});
