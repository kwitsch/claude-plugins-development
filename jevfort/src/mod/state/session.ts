import type { Offered } from "../agents/route.js";
import type { TurnCache } from "../candidates/turn-cache.js";
import type { Effort } from "../effort/effort.js";
import type { EstimateModel } from "../effort/estimate.js";

/** The efforts the band marks: the session's and the one jevfort chose. */
export type EffortBand = {
  configured?: Effort;
  chosen?: Effort;
};

/** What one turn remembers between its steps. */
export type TurnRecord = {
  effort?: Effort;
  bypassId?: string;
  bypassAction?: string;
  cache: TurnCache;
  initial?: Effort;
  seen?: number;
  seenKey?: string;
  stepOff?: boolean;
};

/** The first turn of a loop (the main loop or one subagent) on a model family, the estimate every later turn of Haiku/Fable holds. */
export type FirstTurn = { family?: EstimateModel; from: unknown; effort?: Effort };

/** The conversation state of one `register` call; `forgetConversation` clears what a new or ended session must not keep. */
export type Session = {
  band: EffortBand;
  autoOff: boolean;
  turns: Map<string, TurnRecord>;
  firstTurns: Map<string, FirstTurn>;
  ownCalls: Set<string>;
  scratchpad: { roots: Array<string>; sid: string } | undefined;
  offered: Offered;
  agentTurn: number;
  /** Whether the `auto` tool is registered; registrations outlive a session start, so `forgetConversation` keeps it. */
  isToolReady: boolean;
};

/**
 * A fresh conversation state.
 *
 * @returns The empty state.
 */
export function newSession() {
  const session: Session = { band: {}, autoOff: false, turns: new Map(), firstTurns: new Map(), ownCalls: new Set(), scratchpad: undefined, offered: new Map(), agentTurn: 0, isToolReady: false };

  return session;
}

/**
 * Clears the first-turn estimates, the band, the band's switch and the scratchpad roots (`session.start`, `session.end`).
 *
 * @param session - The state.
 */
export function forgetConversation(session: Session) {
  session.firstTurns.clear();

  session.band = {};
  session.autoOff = false;
  session.scratchpad = undefined;
}
