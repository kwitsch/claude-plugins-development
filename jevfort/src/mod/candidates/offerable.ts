import type { Io } from "../engine/io.js";
import { messageOf } from "../jev/errors.js";
import { turn } from "../state/turn.js";
import { BUILTIN_COMMANDS, dedupeSkills, SKILL_BLOCKLIST_KEY } from "./skills.js";

/**
 * The skills and commands Jev may offer at step 0: plugin and user commands without the built-ins and the blocklist, listed once per turn.
 *
 * @param io - The engine.
 * @returns The deduplicated commands.
 */
export function offerableSkills(io: Io) {
  return (turn.skillList ??= (async () => {
    const commands = await io.commands().catch(() => []);

    const blocked = new Set(await io.storeNames(SKILL_BLOCKLIST_KEY).catch(() => []));

    return dedupeSkills(commands.filter((c) => (c.source === "plugin" || c.source === "user") && !BUILTIN_COMMANDS.has(c.name) && !blocked.has(c.name)));
  })());
}

/**
 * Adds a skill whose own call failed to the stored blocklist and drops the turn's skill list.
 *
 * @param io - The engine.
 * @param name - The skill.
 */
export async function blockSkill(io: Io, name: string) {
  try {
    const list = await io.storeNames(SKILL_BLOCKLIST_KEY);

    if (!list.includes(name)) {
      await io.storeSet(SKILL_BLOCKLIST_KEY, [...list, name]);
    }

    turn.skillList = undefined;
  } catch (error) {
    io.log(`blocking the skill ${name} failed: ${messageOf(error)}`);
  }
}
