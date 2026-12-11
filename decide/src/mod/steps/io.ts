import type { JevAnswer } from "../jev/answer.js";
import type { JevInput } from "../jev/request.js";
import type { Pending } from "../memory.js";
import type { askInput } from "../questions/dialog.js";

/**
 * What the turn-end steps need from the engine; register.ts builds it over `$` for one hook call (the engine does
 * not let `$` itself leave register.ts). Every member fails soft: a failure is `undefined`/`false`, never a throw,
 * except `ask`, whose rejection is the user's refusal.
 */
export type Io = {
  log(text: string): void;
  task(): Promise<string>;
  jev(input: JevInput, types: ReadonlyArray<JevAnswer["type"]>): Promise<ReadonlyArray<JevAnswer> | undefined>;
  complete(model: string, prompt: string): Promise<string | undefined>;
  advisorModel(): Promise<string | undefined>;
  notify(text: string): Promise<void>;
  submit(text: string, identity: string): void;
  ask(input: ReturnType<typeof askInput>): Promise<{ result?: unknown; deny?: string }>;
  spawn(prompt: string): Promise<string | undefined>;
  openPane(path: string): Promise<boolean>;
  closePane(): Promise<void>;
  aborted(): boolean;
};

/** What a whole turn end needs beyond `Io`: the effective mode, the live agents and the wait for the decider agent. */
export type TurnIo = Io & {
  headless(): Promise<boolean>;
  /** `$.agent.list()`; undefined when it failed. */
  agents(): Promise<ReadonlyArray<{ id: string; status: string }> | undefined>;
  /** Records the started decider agent with its deadline; its answer or the deadline sends the next prompt. */
  waitForDecider(agentId: string, pending: Pending): void;
};
