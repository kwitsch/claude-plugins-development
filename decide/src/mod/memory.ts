import type { Background } from "./background.js";
import type { Decision } from "./decisions/context.js";
import type { OpenQuestion } from "./questions/options.js";
import { freshWidgetState } from "./widget.js";
import type { WidgetState } from "./widget.js";

/** A decider agent decide waits for: the questions it got and what the earlier tiers decided. */
export type Pending = { questions: ReadonlyArray<OpenQuestion>; decided: Array<Decision>; identity: string };

/** The mod's per-session memory; `register.ts` owns the one instance. */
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
  /** What the headless button in widget-space shows. */
  widget: WidgetState;
};

/** How the session runs: `batch` is `claude -p` (no interactive user), which is always headless. */
export type Run = { batch: boolean };

/**
 * The memory of a fresh session.
 *
 * @returns The memory.
 */
export const freshMemory = () => ({ pendingOwn: false, switchedOn: false, bareSwitch: false, followUps: 0, handled: [], paneText: undefined, jevPausedUntil: 0, deciders: new Map(), ownAgents: new Set(), background: new Map(), widget: freshWidgetState() }) satisfies Memory;

/**
 * Resets the memory in place (`session.start`, `session.end`): pending decider timers are cancelled.
 *
 * @param mem - The memory.
 */
export function resetMemory(mem: Memory) {
  for (const p of mem.deciders.values()) {
    p.timer.cancel();
  }

  Object.assign(mem, freshMemory());
}
