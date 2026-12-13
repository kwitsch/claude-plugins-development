/** A named terminal color a statustext part may use. */
export type WidgetSpaceColor = "black" | "red" | "green" | "yellow" | "blue" | "magenta" | "cyan" | "white" | "gray";

/** JSON data: the values of a button's press input. */
export type WidgetSpaceJson = string | number | boolean | null | WidgetSpaceJsonArray | { [key: string]: WidgetSpaceJson };

// WARNING: the array branch recurses through this interface; an inline Array<WidgetSpaceJson> makes PluginState hit TS2589 in other plugins' mod tests (decide/src/mod/register.test.ts).
/** A JSON array (the array branch of `WidgetSpaceJson`). */
export interface WidgetSpaceJsonArray extends Array<WidgetSpaceJson> {
  [index: number]: WidgetSpaceJson;
}

/** One string of a statustext, with its own optional style. */
export type WidgetSpacePart = { text: string; color?: WidgetSpaceColor; bold?: boolean; dim?: boolean };

/** What a button press runs: a tool of the registering plugin (`mcp__<plugin>__<name>`) and its input. */
export type WidgetSpacePress = { tool: string; input?: { [key: string]: WidgetSpaceJson } };

/** A registered widget; `plugin` is the registering plugin, taken from the call's origin. */
export type WidgetSpaceWidget =
  | { plugin: string; id: string; title: string; kind: "statustext"; parts: Array<WidgetSpacePart> }
  | { plugin: string; id: string; title: string; kind: "button"; label: string; press: WidgetSpacePress };

/** The input of mcp__widget-space__set_widget: these fields at the top level of $.tool.call's argument, beside `tool`. */
export type WidgetSpaceSetInput = WidgetSpaceWidget extends infer W ? (W extends unknown ? Omit<W, "plugin"> : never) : never;

declare module "claude-code" {
  interface PluginState {
    "widget-space": {
      /** Registered widgets, in first-registration order. */
      widgets: Array<WidgetSpaceWidget>;
      /** Refs (`<plugin>/<id>`) the user hid; mirrors $.store "hidden". */
      hidden: Array<string>;
    };
  }
}
