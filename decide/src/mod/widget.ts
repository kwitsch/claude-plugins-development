import { HEADLESS_TOOL } from "./headless.js";
import { messageOf } from "./text/chars.js";

/** widget-space's registration tool, served to plugins that depend on it. */
export const WIDGET_TOOL = "mcp__widget-space__set_widget";

/** What was last sent to widget-space: the state the checkbox shows, and whether a failure was logged already. */
export type WidgetState = { sent: boolean | undefined; logged: boolean };

/** What `register.ts` takes from the engine: the tool call and a debug log. */
export type WidgetIo = {
  send(input: ReturnType<typeof headlessWidget>): Promise<{ deny?: string; isError?: boolean }>;
  log(text: string): void;
};

/**
 * The state before the first send.
 *
 * @returns Nothing sent, nothing logged.
 */
export const freshWidgetState = () => ({ sent: undefined, logged: false }) satisfies WidgetState;

/**
 * The toolbar checkbox `Headless`, checked while headless is on (widget-space draws `✔️ Headless` / `✖️ Headless`); a
 * press makes widget-space run the headless tool with `checked`, the new state.
 *
 * @param isOn - Whether headless is on.
 * @returns The `set_widget` call (`tool` plus the widget's fields).
 */
export function headlessWidget(isOn: boolean) {
  return {
    tool: WIDGET_TOOL,
    id: "headless",
    title: "Headless",
    category: "toolbar",
    kind: "checkbox",
    label: "Headless",
    checked: isOn,
    onChanged: { tool: `mcp__decide__${HEADLESS_TOOL}` },
  } as const;
}

/**
 * Sends the headless button to widget-space unless it already shows `isOn`. A refusal or error (widget-space is not
 * registered yet) leaves `sent` as it was, so the next call sends again; only the first failure is logged.
 *
 * @param st - What was sent before.
 * @param isOn - Whether headless is on now.
 * @param io - The engine calls.
 */
export async function syncWidget(st: WidgetState, isOn: boolean, io: WidgetIo) {
  if (st.sent === isOn) {
    return;
  }

  try {
    const r = await io.send(headlessWidget(isOn));

    if (r.deny !== undefined || r.isError === true) {
      throw new Error(r.deny ?? "the tool reported an error");
    }

    st.sent = isOn;

    st.logged = false;
  } catch (error) {
    if (!st.logged) {
      st.logged = true;

      io.log(`registering the headless widget failed, retrying at every turn start: ${messageOf(error)}`);
    }
  }
}
