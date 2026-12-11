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
};

export const freshMemory = () => ({ pendingOwn: false, switchedOn: false, bareSwitch: false, followUps: 0, handled: [], paneText: undefined, jevPausedUntil: 0, deciders: new Map(), ownAgents: new Set() }) satisfies Memory;

export function resetMemory(mem: Memory) {
  for (const p of mem.deciders.values()) {
    p.timer.cancel();
  }

  Object.assign(mem, freshMemory());
}
