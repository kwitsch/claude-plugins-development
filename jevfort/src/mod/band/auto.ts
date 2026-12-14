const AUTO_NAME = "auto";

/** The button's tool once registered, what `tool.call` and `tool.offer` match. */
export const AUTO_TOOL = `mcp__jevfort__${AUTO_NAME}`;

/** The `auto` tool's spec for `$.tool.register`: hidden from the model, served at `tool.call`. */
export const AUTO_SPEC = {
  name: AUTO_NAME,
  description: "For the toolbar checkbox only: turns jevfort's effort choice and Jev's decisions on or off for this session.",
  isDeferred: true,
  inputSchema: { type: "object", properties: { mode: { type: "string", enum: ["on", "off"] }, checked: { type: "boolean" } } },
} as const;

/**
 * Reads the `auto` tool's input (the `tool.call` event, whose input fields sit at top level).
 *
 * @param input - The event.
 * @returns `{ mode }` (`checked` true is `on`, false is `off`; without it `mode` is read), or `{ error }`.
 */
export function parseAutoInput(input: unknown) {
  if (typeof input === "object" && input !== null && "checked" in input && typeof input.checked === "boolean") {
    return { mode: input.checked ? ("on" as const) : ("off" as const) };
  }

  const mode = typeof input === "object" && input !== null && "mode" in input ? input.mode : undefined;

  return mode === "on" || mode === "off" ? { mode } : { error: "mode must be on or off" };
}
