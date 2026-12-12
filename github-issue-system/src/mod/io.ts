import type { RunResult } from "./github/gh.js";
import type { Repo } from "./github/json.js";
import type { JevAnswer } from "./jev/answer.js";
import type { JevInput } from "./jev/request.js";
import type { TicketRow } from "./pane.js";
import type { Priority } from "./rating/priority.js";
import { freshTools } from "./tools/state.js";
import type { ToolState } from "./tools/state.js";

/** A background session's status word as `claude agents --json` prints it. */
export type SessionStatus = "busy" | "waiting" | "idle" | "done";

/** What the orchestrator needs of the engine, handed over by `register.ts` as closures (only it touches `$`). */
export type Io = {
  run(argv: ReadonlyArray<string>, init?: { stdin?: string; timeoutMs?: number }): Promise<RunResult>;
  review(argv: ReadonlyArray<string>, input: string): Promise<{ stdout: string; code?: number | null; stderr?: string } | { error: string }>;
  send(sessionId: string, text: string): Promise<{ isDelivered: true } | { isDelivered: false; reason: string }>;
  jev(input: JevInput, types: ReadonlyArray<JevAnswer["type"]>): Promise<ReadonlyArray<JevAnswer> | undefined>;
  now(): Promise<number>;
  log(text: string): void;
  draw(): void;
};

/** The main session's in-memory cache; GitHub is the source of truth. */
export type Memory = {
  repo: Repo | undefined;
  viewer: string;
  interactive: boolean;
  tools: ToolState;
  /** Time of the user's last typed `issues` command: the tool's `on` needs one (the model may not start the loop). */
  askedOn: number;
  cwd: string | undefined;
  headSeen: Map<string, number>;
  sessionGone: Map<string, number>;
  reviewBackoff: Map<string, number>;
  timerCancel: (() => void) | undefined;
  paneOpen: boolean;
  ticking: boolean;
  lastTick: number | undefined;
  rows: Array<TicketRow>;
  paneText: string | undefined;
  lastError: string | undefined;
  sessions: Map<string, SessionStatus> | null;
  reviewing: Set<number>;
  signalled: Map<number, string>;
  lastFindings: Map<number, { head: string; text: string }>;
  failedDispatch: Map<number, string>;
  reviewFailures: Map<string, number>;
  cleanupTries: Map<string, number>;
  removed: Set<string>;
  merged: Map<string, { issue: number; title: string; url: string; prNumber: number; prUrl: string }>;
  jevPausedUntil: number;
  priorities: Map<number, Priority>;
  /** Activation generation: bumped by every stop and reset so awaiting work can tell it is stale. */
  gen: number;
};

/**
 * A memory before `on`.
 *
 * @returns The memory.
 */
export function freshMemory() {
  const mem: Memory = {
    repo: undefined,
    viewer: "",
    interactive: false,
    tools: freshTools(),
    askedOn: Number.NEGATIVE_INFINITY,
    cwd: undefined,
    headSeen: new Map(),
    sessionGone: new Map(),
    reviewBackoff: new Map(),
    timerCancel: undefined,
    paneOpen: false,
    ticking: false,
    lastTick: undefined,
    rows: [],
    paneText: undefined,
    lastError: undefined,
    sessions: null,
    reviewing: new Set(),
    signalled: new Map(),
    lastFindings: new Map(),
    failedDispatch: new Map(),
    reviewFailures: new Map(),
    cleanupTries: new Map(),
    removed: new Set(),
    merged: new Map(),
    jevPausedUntil: 0,
    priorities: new Map(),
    gen: 0,
  };

  return mem;
}

/**
 * Forgets what a stopped loop measured (first sight of heads and of missing sessions, review pauses, the tool probes),
 * so a later `on` starts its clocks anew instead of marking everything that waited meanwhile as stuck.
 *
 * @param mem - The memory.
 */
export function restartMemory(mem: Memory) {
  mem.headSeen.clear();

  mem.sessionGone.clear();

  mem.reviewBackoff.clear();

  mem.tools = freshTools();
}

/**
 * Resets a memory in place (`session.start`, `session.end`); the interactive flag survives, a following `session.start` sets it.
 *
 * @param mem - The memory.
 */
export function resetMemory(mem: Memory) {
  const gen = mem.gen + 1;
  const interactive = mem.interactive;

  Object.assign(mem, freshMemory());

  mem.gen = gen;
  // WARNING: /clear and an in-process /resume raise session.end without a session.start after it; only session.start knows whether the session is interactive.
  mem.interactive = interactive;
}
