import { pluginConfig } from "@kwitsch/tsdown-preset-claude-code";
import type { PresetOptions } from "@kwitsch/tsdown-preset-claude-code";
import { readFileSync } from "node:fs";

const { claudePlugin } = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as { claudePlugin: PresetOptions["manifest"] };

export default await pluginConfig({
  hooksTemplate: "hooks.template.json",
  scripts: { bin: ["src/bin/ship-ensure-mergeable.ts", "src/bin/ship-pr.ts"] },
  manifest: claudePlugin,
});
