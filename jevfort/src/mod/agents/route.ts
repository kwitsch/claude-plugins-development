import { clip } from "../context/context.js";
import type { Io } from "../engine/io.js";
import { choice, isRecord } from "../jev/answers.js";
import { askJev } from "../jev/ask.js";
import { MAX_CHOICE_OPTIONS } from "../jev/tools.js";
import { GENERAL, SWITCH_AT } from "./agents.js";

/** The agent types offered in the latest turn, by name. */
export type Offered = Map<string, { description: string; turn: number }>;

/** An `agent.offer` or `Agent` call as the routing reads it. */
type AgentInput = { agent?: unknown; description?: unknown; subagent_type?: unknown; prompt?: unknown };

/**
 * Records which agent types the turn offers: an offer the chain refused is forgotten.
 *
 * @param offered - The offers so far.
 * @param turn - The turn counter.
 * @param e - The offer.
 * @param r - What the rest of the chain answered.
 */
export function recordOffer(offered: Offered, turn: number, e: AgentInput, r: unknown) {
  if (isRecord(r) && r["isOffered"] === false) {
    if (typeof e.agent === "string") {
      offered.delete(e.agent);
    }
  } else if (typeof e.agent === "string" && typeof e.description === "string") {
    offered.set(e.agent, { description: e.description, turn });
  }
}

/**
 * Asks Jev which offered agent type suits a general-purpose subagent's task.
 *
 * @param io - The engine.
 * @param offered - The offers so far (older turns' offers are dropped).
 * @param e - The `Agent` call.
 * @returns The agent type to switch to, or undefined to keep the call.
 */
export async function pickAgentType(io: Io, offered: Offered, e: AgentInput) {
  const claudeType = typeof e.subagent_type === "string" ? e.subagent_type : "";
  const latest = Math.max(...[...offered.values()].map((o) => o.turn));

  for (const [name, o] of offered) {
    if (o.turn < latest) {
      offered.delete(name);
    }
  }

  if (offered.size < 2 || !GENERAL.has(claudeType)) {
    return undefined;
  }

  const criteria: Record<string, string> = {};

  for (const [name, o] of [...offered].slice(0, MAX_CHOICE_OPTIONS)) {
    criteria[name] = clip(o.description, 200);
  }

  const r = await askJev(
    io,
    { task: clip(typeof e.prompt === "string" ? e.prompt : "", 3000), description: typeof e.description === "string" ? e.description : "" },
    { agent_type: { type: "choice", instructions: "Which agent type is best suited to carry out `task`?", criteria } },
  );

  if (!r.ok) {
    return undefined;
  }

  const answer = choice(r.answers, "agent_type");

  if (!answer) {
    return undefined;
  }

  const p = answer.probabilities[answer.choice] ?? 0;

  return !GENERAL.has(answer.choice) && Object.hasOwn(criteria, answer.choice) && p >= SWITCH_AT ? answer.choice : undefined;
}
