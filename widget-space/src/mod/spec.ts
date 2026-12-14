import { CATEGORIES } from "./layout/places.js";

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
  description: "For plugins only: registers or updates one widget of the calling plugin above the prompt, in the status line or in the prompt hint.",
  isDeferred: true,
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string" },
      title: { type: "string" },
      category: { type: "string", enum: [...CATEGORIES] },
      kind: { type: "string", enum: ["statustext", "button", "infotext", "checkbox"] },
      parts: { type: "array", items: { type: "object" } },
      label: { type: "string" },
      press: { type: "object" },
      checked: { type: "boolean" },
      onChanged: { type: "object" },
      text: { type: "string" },
    },
    required: ["id", "title", "category", "kind"],
  },
} as const;
