import { pluginConfig } from "@kwitsch/tsdown-preset-claude-code";
import type { PresetOptions } from "@kwitsch/tsdown-preset-claude-code";
import { readFileSync } from "node:fs";
import { URL } from "node:url";

const pkg: unknown = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8"));
const claudePlugin: PresetOptions["manifest"] = typeof pkg === "object" && pkg !== null && "claudePlugin" in pkg && typeof pkg.claudePlugin === "object" && pkg.claudePlugin !== null ? pkg.claudePlugin : undefined;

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
