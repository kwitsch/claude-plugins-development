#!/usr/bin/env node
import { readManifestVersion, serveMcp } from "@shared/mcp-core.js";
import type { ToolDef } from "@shared/mcp-core.js";
import { formatPre } from "./handlers.js";
import type { FormatPreInput, HookResult } from "./handlers.js";

serveMcp({
  name: "universal-format-hooks",
  version: readManifestVersion(import.meta.url),
  tools: {
    format_pre: {
      description: "PreToolUse Write|Edit: format the content before the write (updatedInput): the prettier languages in-process with the bundled prettier, Kotlin, Python, Go and Rust through the first CLI formatter on PATH, fed on stdin.",
      handler: formatPre satisfies ToolDef<FormatPreInput, HookResult>["handler"],
    },
  },
});
