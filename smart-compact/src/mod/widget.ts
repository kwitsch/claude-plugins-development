const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** widget-space's registration tool, served to plugins that depend on it. */
export const WIDGET_TOOL = "mcp__widget-space__set_widget";

/** What was last sent to widget-space and whether a failure was logged since the last success. */
export type WidgetState = { sent: string | undefined; logged: boolean };

/** What `register.ts` takes from the engine: the tool call and a debug log. */
export type WidgetIo = {
  send(input: ReturnType<typeof cacheWidget>): Promise<{ deny?: string; isError?: boolean }>;
  log(text: string): void;
};

/**
 * The state before the first send.
 *
 * @returns Nothing sent, nothing logged.
 */
export const freshWidgetState = () => ({ sent: undefined, logged: false }) satisfies WidgetState;

/**
 * The infobar widget of the prompt cache.
 *
 * @param text - The widget text; empty draws nothing.
 * @returns The `set_widget` call.
 */
export function cacheWidget(text: string) {
  return { tool: WIDGET_TOOL, id: "cache", title: "Prompt cache", category: "infobar", kind: "infotext", text } as const;
}

/**
 * Sends the cache text to widget-space unless it was sent already. A refusal or error (widget-space is not registered
 * yet) leaves `sent` as it was, so the next call sends again; a failure is logged once until the next success.
 *
 * @param st - What was sent before.
 * @param text - The text now.
 * @param io - The engine calls.
 */
export async function sendCache(st: WidgetState, text: string, io: WidgetIo) {
  if (st.sent === text) {
    return;
  }

  try {
    const r = await io.send(cacheWidget(text));

    if (r.deny !== undefined || r.isError === true) {
      throw new Error(r.deny ?? "the tool reported an error");
    }

    st.sent = text;

    st.logged = false;
  } catch (error) {
    if (!st.logged) {
      st.logged = true;

      io.log(`sending the cache widget failed, retrying at the next refresh: ${messageOf(error)}`);
    }
  }
}
