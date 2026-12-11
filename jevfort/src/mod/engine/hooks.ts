import type { Args, Chunk as EventChunk, EventResult, HookStream } from "claude-code";

/** The input of a `turn.step` hook. */
export type Step = Args<"turn.step">;

/** The stream the rest of the chain answers a `turn.step` with. */
export type StepRun = HookStream<EventChunk<"turn.step">, EventResult<"turn.step">>;

/** The input of a `turn.complete` hook. */
export type TurnEnd = Args<"turn.complete">;

/** What a `tool.check` hook answers. */
export type Verdict = EventResult<"tool.check">;

/** A chunk a `turn.step` hook streams. */
export type StepChunk = EventChunk<"turn.step">;

/** What a `turn.step` hook returns when its stream ends. */
export type StepResult = EventResult<"turn.step">;
