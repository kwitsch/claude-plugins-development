import type { EngineInterface } from "claude-code";
import { PANE_DESCRIPTION } from "./turn-end.js";

/** What `$.tool.register` takes. */
export type ToolSpec = Parameters<EngineInterface["tool"]["register"]>[0];

/** The headless tool's bare name (`mcp__decide__headless` once registered). */
export const HEADLESS_TOOL = "headless";

/** The pane tool's bare name (`mcp__decide__pane` once registered). */
export const PANE_TOOL = "pane";

/** The headless tool: on, off or status. */
export const HEADLESS_SPEC: ToolSpec = {
  name: HEADLESS_TOOL,
  description: "Turns decide's headless mode on or off for this session, or reports it. Headless: open questions are decided by the advisor or a decider agent instead of the user.",
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: { mode: { type: "string", enum: ["on", "off", "status"], description: "on, off, or status to report the mode." } },
    required: ["mode"],
  },
};

/** The pane tool: open a markdown file in the side pane, or close it. */
export const PANE_SPEC: ToolSpec = {
  name: PANE_TOOL,
  description: PANE_DESCRIPTION,
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["open", "close"], description: "open shows the file, close hides the pane." },
      path: { type: "string", description: "Absolute path of a .md file; required for open." },
    },
    required: ["action"],
  },
};
