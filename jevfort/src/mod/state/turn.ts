import type { CommandInfo, ToolInfo } from "../engine/data.js";

/** What one turn reads from the engine once, and whether a main-loop turn runs. */
type TurnState = {
  running: boolean;
  readBetween: boolean;
  jevTools: Promise<Array<string>> | undefined;
  toolListing: Promise<Array<ToolInfo>> | undefined;
  skillList: Promise<Array<CommandInfo>> | undefined;
  haikuPath: Promise<boolean> | undefined;
  jevMissingAt: number | undefined;
};

/** The module-level turn state: the reads live until a main-loop `turn.complete` (or the next step after a read between turns) drops them. */
export const turn: TurnState = {
  running: false,
  readBetween: false,
  jevTools: undefined,
  toolListing: undefined,
  skillList: undefined,
  haikuPath: undefined,
  jevMissingAt: undefined,
};

/** Drops every per-turn read, so jev-api appearing or going away takes effect from the next turn. */
export function dropTurnReads() {
  turn.readBetween = false;
  turn.jevTools = undefined;
  turn.toolListing = undefined;
  turn.skillList = undefined;
  turn.haikuPath = undefined;
  turn.jevMissingAt = undefined;
}
