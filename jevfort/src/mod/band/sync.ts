import type { Io } from "../engine/io.js";
import type { Config } from "../state/config.js";
import type { Session } from "../state/session.js";
import { ui } from "../state/ui.js";
import { autoWidget, effortWidget } from "./widgets.js";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function run(io: Io, cfg: Config, ses: Session) {
  const isReady = ui.jevState === "";

  if (!cfg.routing || (!isReady && !ui.sent.has("effort"))) {
    return;
  }

  try {
    if (!ses.isToolReady) {
      await io.registerAuto();

      ses.isToolReady = true;
    }

    for (const w of [effortWidget(cfg, ses.band, isReady), autoWidget(ses.autoOff)]) {
      const json = JSON.stringify(w);

      if (ui.sent.get(w.id) !== json) {
        const r = await io.widget(w);

        if (r.deny !== undefined || r.isError === true) {
          throw new Error(r.deny ?? "the tool reported an error");
        }

        ui.sent.set(w.id, json);
      }
    }

    ui.isLogged = false;
  } catch (error) {
    if (!ui.isLogged) {
      ui.isLogged = true;

      io.log(`sending the toolbar widgets failed, retrying at the next sync: ${messageOf(error)}`);
    }
  }
}

/**
 * Sends the effort row and the Jevfort button to widget-space when their content changed. Nothing is sent with
 * `routing` off or before jev-api is ready (a row sent earlier is emptied when jev-api goes away). A failure (the
 * `auto` tool or widget-space is not there yet) is logged once and retried at the next call. Calls are serialized, and
 * each is awaited inside a hook (a `$.tool.call` from an unawaited chain skips the plugin's hooks).
 *
 * @param io - The engine.
 * @param cfg - The options.
 * @param ses - The conversation state.
 */
export function syncWidgets(io: Io, cfg: Config, ses: Session) {
  const next = ui.chain.then(() => run(io, cfg, ses));

  ui.chain = next;

  return next;
}
