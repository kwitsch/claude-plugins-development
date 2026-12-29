import type { Countdown } from "./countdown.js";
import { freshStopState } from "./stop.js";
import type { StopState } from "./stop.js";
import { freshWidgetState } from "./widget.js";
import type { WidgetState } from "./widget.js";

/** What the module remembers of the running session. */
export type Memory = WidgetState & StopState & {
  running: boolean;
  registered: boolean;
  queued: boolean;
  owesFollowUp: boolean;
  isHeadless: boolean;
  autoAt: number | undefined;
  nextAt: number;
  ownsWindow: boolean;
  agents: Set<string>;
  epoch: number;
  compactedFor: number;
  countdown: Countdown | undefined;
  ticker: { cancel(): void } | undefined;
  timer: { cancel(): void } | undefined;
};

/**
 * The memory of a session that just began.
 *
 * @returns The fresh memory.
 */
export const freshMemory = () => {
  const fresh: Memory = { running: false, registered: false, queued: false, owesFollowUp: false, isHeadless: false, autoAt: undefined, nextAt: 0, ownsWindow: false, agents: new Set(), epoch: 0, compactedFor: 0, countdown: undefined, ...freshStopState(), ...freshWidgetState(), ticker: undefined, timer: undefined };

  return fresh;
};
