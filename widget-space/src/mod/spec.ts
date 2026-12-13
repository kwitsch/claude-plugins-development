/** The set tool's bare name, as registered. */
export const SET_TOOL = "set_widget";

/** The set tool's full name once registered, what `tool.call` and `tool.offer` match. */
export const SET_TOOL_FULL = "mcp__widget-space__set_widget";

/** The slash command that opens the widget menu (`/widgets`). */
export const MENU_COMMAND = "widgets";

/** The id of the widget menu's Pane. */
export const MENU_ID = "widget-space-menu";

/** The colors a statustext part may name. */
export const COLORS = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white", "gray"] as const;

/** The set tool's spec for `$.tool.register`: hidden from the model, served at `tool.call`. */
export const SET_SPEC = {
  name: SET_TOOL,
  description: "For plugins only: registers or updates one widget of the calling plugin in widget-space's row above the prompt.",
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string" },
      title: { type: "string" },
      kind: { type: "string", enum: ["statustext", "button"] },
      parts: { type: "array", items: { type: "object" } },
      label: { type: "string" },
      press: { type: "object" },
    },
    required: ["id", "title", "kind"],
  },
} as const;
