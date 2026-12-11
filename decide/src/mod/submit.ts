import { cut } from "./text/chars.js";

const BARE_SWITCH = /^\s*(?:on|off|status)?\s*$/i;

const TYPED = new Set(["composer", "sdk", "bridge", "slack-ping"]);

const STORED_TASK_MAX = 20_000;

/**
 * What a submitted prompt means to decide: the hand-back of a decider agent decide started (to drop), a bare
 * `/decide:headless [on|off|status]`, and the task to store (a prompt the user typed, no bare switch, no command
 * without arguments).
 *
 * @param e - The `prompt.submit` event.
 * @param ownAgents - The decider agents decide started.
 * @returns `ownAgent` (the id whose hand-back this is), `bareSwitch`, and `task` (undefined: keep the stored one).
 */
export function readSubmit(e: { text: string; command?: { name: string; args?: string } | undefined; isMeta?: true | undefined; origin?: unknown }, ownAgents: ReadonlySet<string>) {
  // WARNING: read defensively: a prompt raised without an origin (the test kit's own submits) must not fail the hook.
  const origin = typeof e.origin === "object" && e.origin !== null && "kind" in e.origin && typeof e.origin.kind === "string" ? { kind: e.origin.kind } : {};
  const own = [...ownAgents].find((id) => e.text.includes(`from="${id}"`));
  const ownAgent = own !== undefined && (origin.kind === "peer" || e.isMeta === true) ? own : undefined;
  const bareSwitch = e.command?.name === "decide:headless" && BARE_SWITCH.test(e.command.args ?? "");
  const typed = TYPED.has(origin.kind ?? "") && e.isMeta !== true;
  const task = typed && !bareSwitch && (e.command === undefined || (e.command.args ?? "").trim() !== "") && e.text.trim() !== "" ? cut(e.text, STORED_TASK_MAX) : undefined;

  return { ownAgent, bareSwitch, task };
}
