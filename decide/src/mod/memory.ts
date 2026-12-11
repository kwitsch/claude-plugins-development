import type { Background } from "./background.js";
import type { Pending } from "./turn-flow.js";

export type Memory = {
  pendingOwn: boolean;
  switchedOn: boolean;
  bareSwitch: boolean;
  followUps: number;
  handled: Array<string>;
  paneText: string | undefined;
  jevPausedUntil: number;
  deciders: Map<string, Pending & { timer: { cancel(): void } }>;
  ownAgents: Set<string>;
  /** Background work the main conversation waits on: while any runs, a turn end is no stop. */
  background: Background;
};

export const freshMemory = () => ({ pendingOwn: false, switchedOn: false, bareSwitch: false, followUps: 0, handled: [], paneText: undefined, jevPausedUntil: 0, deciders: new Map(), ownAgents: new Set(), background: new Map() }) satisfies Memory;

export function resetMemory(mem: Memory) {
  for (const p of mem.deciders.values()) {
    p.timer.cancel();
  }

  Object.assign(mem, freshMemory());
}
