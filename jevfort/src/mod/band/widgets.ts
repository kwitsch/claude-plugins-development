import { EFFORT_ORDER } from "../effort/effort.js";
import { inBandRange } from "../effort/estimate.js";
import type { Config } from "../state/config.js";
import type { EffortBand } from "../state/session.js";
import { AUTO_TOOL } from "./auto.js";
import { levelStyle } from "./style.js";

/** widget-space's registration tool, served to plugins that depend on it. */
export const WIDGET_TOOL = "mcp__widget-space__set_widget";

/**
 * The effort row: the levels of the configured range plus the session's and the chosen one, the session's bold, the
 * chosen one blue, the rest dim (`levelStyle`); one space between levels.
 *
 * @param cfg - The options.
 * @param band - The session's and the chosen effort.
 * @param isShown - Whether the row has content: false gives a widget without parts, which draws nothing.
 * @returns The `set_widget` call.
 */
export function effortWidget(cfg: Config, band: EffortBand, isShown: boolean) {
  const levels = EFFORT_ORDER.filter((level) => inBandRange(level, cfg.effortRange) || level === band.configured || level === band.chosen);

  const parts = levels.map((level, i) => {
    const style = levelStyle(level, band);

    return { text: i < levels.length - 1 ? `${level} ` : level, ...(style.bold && { bold: true }), ...(style.color && { color: style.color }), ...(style.dimColor && { dim: true }) };
  });

  return { tool: WIDGET_TOOL, id: "effort", title: "Effort", category: "toolbar", kind: "statustext", parts: isShown ? parts : [] } as const;
}

/**
 * The toolbar checkbox `Jevfort`, checked while Jevfort is on; widget-space draws `✔️ Jevfort` / `✖️ Jevfort` and, when it is pressed, runs the `auto` tool with `checked`.
 *
 * @param isOff - Whether Jevfort is switched off.
 * @returns The `set_widget` call.
 */
export function autoWidget(isOff: boolean) {
  return { tool: WIDGET_TOOL, id: "auto", title: "Jevfort", category: "toolbar", kind: "checkbox", label: "Jevfort", checked: !isOff, onChanged: { tool: AUTO_TOOL } } as const;
}

/** What `set_widget` is called with: the tool name and the widget's fields. */
export type WidgetCall = ReturnType<typeof effortWidget> | ReturnType<typeof autoWidget>;
