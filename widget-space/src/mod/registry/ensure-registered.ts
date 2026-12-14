import type { EngineInterface } from "claude-code";
import { MENU_DESCRIPTION } from "../layout/texts.js";
import { debug } from "../log.js";
import { MENU_COMMAND, SET_SPEC, SET_TOOL } from "../spec.js";
import { messageOf } from "../text.js";

type RegItem = { isDone: boolean; isLogged: boolean };

/** The retry state of the two registrations: the `set_widget` tool and the `/widgets` command. */
export type Reg = { tool: RegItem; command: RegItem };

async function registerOne($: EngineInterface, item: RegItem, what: string, attempt: () => Promise<void>) {
  if (item.isDone) {
    return;
  }

  try {
    await attempt();

    item.isDone = true;
  } catch (error) {
    if (!item.isLogged) {
      item.isLogged = true;

      debug($, `registering ${what} failed, retrying at every turn start: ${messageOf(error)}`);
    }
  }
}

/**
 * Registers the `set_widget` tool and the `/widgets` command that are not registered yet. A failure writes one debug line per item and leaves the item for the next call.
 *
 * @param $ - The engine.
 * @param reg - The retry state.
 * @returns A promise that settles when both attempts are done.
 */
export async function ensureRegistered($: EngineInterface, reg: Reg) {
  await registerOne($, reg.tool, `the ${SET_TOOL} tool`, async () => {
    await $.tool.register(SET_SPEC);
  });

  await registerOne($, reg.command, `/${MENU_COMMAND}`, async () => {
    await $.command.register({ name: MENU_COMMAND, description: MENU_DESCRIPTION, immediate: true });
  });
}
