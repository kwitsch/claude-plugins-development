import { SET_TOOL, MENU_COMMAND } from "../spec.js";
import { messageOf } from "../text.js";

type RegItem = { isDone: boolean; isLogged: boolean };

/** The registrations and the debug log that `ensureRegistered` calls. */
export type RegCalls = { registerTool: () => Promise<void>; registerCommand: () => Promise<void>; debug: (text: string) => void };

/** The retry state of the two registrations: the `set_widget` tool and the `/widgets` command. */
export type Reg = { tool: RegItem; command: RegItem };

async function registerOne(debug: (text: string) => void, item: RegItem, what: string, attempt: () => Promise<void>) {
  if (item.isDone) {
    return;
  }

  try {
    await attempt();

    item.isDone = true;
  } catch (error) {
    if (!item.isLogged) {
      item.isLogged = true;

      debug(`registering ${what} failed, retrying at every turn start: ${messageOf(error)}`);
    }
  }
}

/**
 * Registers the `set_widget` tool and the `/widgets` command that are not registered yet. A failure writes one debug line per item and leaves the item for the next call.
 *
 * @param reg - The retry state.
 * @param calls - The two registrations and the debug log, closed over the engine by the caller.
 * @returns A promise that settles when both attempts are done.
 */
export async function ensureRegistered(reg: Reg, calls: RegCalls) {
  await registerOne(calls.debug, reg.tool, `the ${SET_TOOL} tool`, calls.registerTool);

  await registerOne(calls.debug, reg.command, `/${MENU_COMMAND}`, calls.registerCommand);
}
