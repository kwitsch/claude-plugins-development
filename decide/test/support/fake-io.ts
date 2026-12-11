import type { JevAnswer } from "../../src/mod/jev/answer.ts";
import type { JevInput } from "../../src/mod/jev/request.ts";
import type { Io } from "../../src/mod/steps/io.ts";

/** The open paragraph of `ANSWER`. */
export const EXCERPT = "**Open decision:** which way to go:";

/** A final answer with an open decision, two bold-labelled options and a named plan file. */
export const ANSWER = `Half of it is done.\n\n${EXCERPT}\n\n- **A** keep the server\n- **B** drop the server\n\nThe plan is at /p/plan.md.`;

/** The repeat guard's identity of `EXCERPT`. */
export const IDENTITY = "Open decision: which way to go:";

/** What the fake engine answers. */
export type Fake = {
  jev?: Array<ReadonlyArray<JevAnswer> | undefined>;
  model?: Record<string, Array<string | undefined>>;
  advisor?: string;
  ask?: { result?: unknown; deny?: string } | Error;
  spawn?: string;
  panes?: Record<string, boolean>;
};

/**
 * An `Io` over canned answers that records every call.
 *
 * @param fx - The canned answers.
 * @returns The io and its records.
 */
export function fakeIo(fx: Fake) {
  const log: Array<string> = [];
  const jevInputs: Array<JevInput> = [];
  const models: Array<string> = [];
  const notified: Array<string> = [];
  const submitted: Array<{ text: string; identity: string }> = [];
  const asked: Array<unknown> = [];
  const spawned: Array<string> = [];
  const steps: Array<string> = [];
  const jev = [...(fx.jev ?? [])];

  const io: Io = {
    log: (text) => log.push(text),
    task: async () => "Ship the feature.",
    jev: async (input) => {
      jevInputs.push(input);

      return jev.shift();
    },
    complete: async (model) => {
      models.push(model);

      return fx.model?.[model]?.shift();
    },
    advisorModel: async () => fx.advisor,
    notify: async (text) => {
      notified.push(text);
    },
    submit: (text, identity) => submitted.push({ text, identity }),
    ask: async (input) => {
      asked.push(input);

      steps.push("ask");

      if (fx.ask instanceof Error) {
        throw fx.ask;
      }

      return fx.ask ?? { deny: "no answer stub" };
    },
    spawn: async (prompt) => {
      spawned.push(prompt);

      return fx.spawn;
    },
    openPane: async (path) => {
      steps.push(`open ${path}`);

      return fx.panes?.[path] ?? false;
    },
    closePane: async () => {
      steps.push("close");
    },
    aborted: () => false,
  };

  return { io, log, jevInputs, models, notified, submitted, asked, spawned, steps };
}

/**
 * A parsed jev choice answer.
 *
 * @param c - The choice.
 * @param probabilities - The probabilities by option.
 * @returns The answer.
 */
export const choice = (c: string, probabilities: Record<string, number>): JevAnswer => ({ type: "choice", choice: c, probabilities });
