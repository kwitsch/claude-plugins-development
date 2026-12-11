import type { SessionMessages } from "../engine/data.js";
import type { Io } from "../engine/io.js";
import { splitTurn } from "./context.js";

/**
 * The transcript of the main loop or of one subagent.
 *
 * @param io - The engine.
 * @param agentId - The subagent, or undefined for the main loop.
 * @returns The messages.
 */
export async function readMessages(io: Io, agentId?: string) {
  return io.messages(agentId);
}

/**
 * The request a turn answers and its steps so far, from messages already read.
 *
 * @param messages - What `readMessages` answered.
 * @returns The turn, or undefined when the answer is no list.
 */
export function turnOf(messages: SessionMessages) {
  if (!Array.isArray(messages)) {
    return undefined;
  }

  return splitTurn(messages);
}

/**
 * The turn of the main loop or of one subagent.
 *
 * @param io - The engine.
 * @param agentId - The subagent, or undefined for the main loop.
 * @returns The turn, or undefined.
 */
export async function readTurn(io: Io, agentId?: string) {
  return turnOf(await readMessages(io, agentId));
}

/**
 * The last assistant reply, cut to its last 800 characters.
 *
 * @param messages - What `readMessages` answered.
 * @returns The reply, or undefined.
 */
export function previousReply(messages: SessionMessages) {
  if (!Array.isArray(messages)) {
    return undefined;
  }

  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];

    if (m.role === "assistant" && m.text.trim()) {
      return m.text.length > 800 ? `…${m.text.slice(-800).replace(/^[\uDC00-\uDFFF]/, "")}` : m.text;
    }
  }

  return undefined;
}
