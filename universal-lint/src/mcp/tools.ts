import type { ToolDef } from "@shared/mcp-core.js";
import type { Answer, createHandlers, ToolArgs } from "./handlers.js";

type Handlers = ReturnType<typeof createHandlers>;

export interface ToolTable {
  [name: string]: ToolDef<ToolArgs, Answer>;
}

/**
 * The MCP tool table of the lint server: one entry per handler of `createHandlers` except `closeAll`. Kept out of
 * `server.ts` (which starts the stdio server at import) so a unit test can read it.
 *
 * @param h - The handlers of the server's one `createHandlers()`.
 * @returns The table `serveMcp` serves: `file_edited` and `next_report` model-visible, the rest hook-only.
 */
export function buildTools(h: Handlers) {
  return {
    file_edited: {
      description: "Internal: called by the universal-lint plugin after a Write or Edit to lint the written file read-only. A call without the plugin's session key is ignored.",
      modelVisible: true,
      inputSchema: { type: "object", properties: { key: { type: "string" }, cwd: { type: "string" }, session_id: { type: "string" }, agent_id: { type: "string" }, tool_name: { type: "string" }, tool_input: { type: "object" }, tool_response: { type: "object" } }, required: ["cwd", "session_id", "tool_name", "tool_input"] },
      handler: h.file_edited,
    },
    next_report: {
      description: "Internal: called by the universal-lint plugin while the session is idle to learn whether a lint report is ready. A call without the plugin's session key is ignored.",
      modelVisible: true,
      inputSchema: { type: "object", properties: { key: { type: "string" }, session_id: { type: "string" }, wait_ms: { type: "number" } }, required: ["session_id"] },
      handler: h.next_report,
    },
    stop: { description: "Stop and SubagentStop: lint the stopping agent's files no report has covered yet and block the stop once with the findings.", handler: h.stop },
    file_changed: { description: "FileChanged: lint a watched file changed outside Write/Edit; findings are reported later.", handler: h.file_changed },
    prompt_submitted: { description: "UserPromptSubmit: hand the main conversation its ready lint reports as context.", handler: h.prompt_submitted },
    subagent_started: { description: "SubagentStart: record that a subagent of the session is active, so FileChanged events are held for its SubagentStop.", handler: h.subagent_started },
  } satisfies ToolTable;
}
