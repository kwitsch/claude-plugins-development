import type { summarize } from "../context/context.js";
import type { Step } from "../engine/hooks.js";
import type { Io } from "../engine/io.js";
import type { Config } from "../state/config.js";
import type { Session, TurnRecord } from "../state/session.js";

/** What every part of a `turn.step` works on. */
export type StepEnv = {
  io: Io;
  cfg: Config;
  ses: Session;
  e: Step;
  turn: TurnRecord;
};

/** The state sent to Jev with a step's questions. */
export type JevState = {
  request: string;
  previous_reply?: string;
  recent?: ReturnType<typeof summarize>;
  cwd?: string;
  effort?: Step["effort"];
  delta?: ReturnType<typeof summarize>;
};
