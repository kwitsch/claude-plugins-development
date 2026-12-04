import { pluginConfig } from "@kwitsch/tsdown-preset-claude-code";
import type { PresetOptions } from "@kwitsch/tsdown-preset-claude-code";
import { readFileSync } from "node:fs";

const { claudePlugin } = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as { claudePlugin: PresetOptions["manifest"] };

export default await pluginConfig({
  hooksTemplate: "hooks.template.json",
  scripts: {
    skills: {
      "cc-compress": ["src/skills/cc-compress/scripts/compress.ts"],
      "lsp-audit": ["src/skills/lsp-audit/scripts/audit-lsp.ts"],
      "repository-audit": ["src/skills/repository-audit/scripts/detect-tools.ts"],
    },
  },
  manifest: claudePlugin,
});
