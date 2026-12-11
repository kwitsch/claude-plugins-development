import { CONTINUE_PROMPT } from "./questions.js";
import { HEADLESS_STUCK_NOTICE, identityOf, MAX_FOLLOW_UPS, notice, noticeParagraph, OPEN_QUESTION_NOTICE, STOPPED_NOTICE, TASK_DONE_NOTICE, TURN_DONE_NOTICE, UNCONFIRMED_NOTICE } from "./turn-end.js";
import type { Verdict } from "./verdict.js";

/**
 * What a main-loop turn end leads to. `ask` puts the open question to the user (headless off), `decide` lets the
 * tiers decide it (headless on), `submit` sends `text` as the next prompt; `identity` is what the repeat guard
 * records for each of the three.
 */
export type Action = { kind: "none" } | { kind: "notify"; text: string } | { kind: "ask" | "decide"; identity: string } | { kind: "submit"; text: string; identity: string };

/** What `nextAction` decides on: the turn end, the judge's verdict and the mod's follow-up memory. */
export type TurnEnd = {
  reason: string;
  answer: string;
  /** The judge's verdict; absent for a turn end that is no answer. */
  verdict: Verdict | undefined;
  headless: boolean;
  /** The headless tool turned headless on in this turn: no finish notification and no continue prompt. */
  switchedOn: boolean;
  followUps: number;
  /** The identities decide acted on since the last turn it did not start, oldest first. */
  handled: ReadonlyArray<string>;
};

/**
 * Decides what a main-loop turn end leads to (pure; register.ts performs it).
 *
 * - aborted: nothing; error or refusal: a notification only.
 * - open_decision: off asks the user, on decides; both stop with a notification at an identity already handled since
 *   the last user turn (repeat guard) or after `MAX_FOLLOW_UPS` own prompts (runaway guard).
 * - stopped_early or blocked: off notifies; on submits `CONTINUE_PROMPT` under the same guards.
 * - done or info: off notifies that the turn ended; on sends the one finish notification, or the "not confirmed"
 *   notice when only the regex fallback judged.
 * - The turn that switched headless on ends quietly unless something is open.
 *
 * @param input - The turn end, the verdict and the memory.
 * @returns The action.
 */
export function nextAction(input: TurnEnd) {
  const none: Action = { kind: "none" };

  if (input.reason === "aborted") {
    return none;
  }

  const v = input.verdict;

  if (input.reason !== "answer" || v === undefined) {
    return { kind: "notify", text: `Turn ended: ${input.reason}.` } satisfies Action;
  }

  // WARNING: every identity since the last user turn, not only the last one: a stuck model alternates between two answers.
  const stopped = (identity: string) => input.handled.includes(identity) || input.followUps >= MAX_FOLLOW_UPS;

  if (v.state === "open_decision") {
    const identity = identityOf(v.excerpt) || v.excerpt;

    if (stopped(identity)) {
      return { kind: "notify", text: notice(input.headless ? HEADLESS_STUCK_NOTICE : OPEN_QUESTION_NOTICE, identity) } satisfies Action;
    }

    return { kind: input.headless ? "decide" : "ask", identity } satisfies Action;
  }

  if (input.switchedOn) {
    return none;
  }

  const last = noticeParagraph(input.answer);

  if (v.state === "stopped_early" || v.state === "blocked") {
    if (!input.headless) {
      return { kind: "notify", text: notice(STOPPED_NOTICE, last) } satisfies Action;
    }

    const identity = identityOf(input.answer);

    if (stopped(identity)) {
      return { kind: "notify", text: notice(HEADLESS_STUCK_NOTICE, last) } satisfies Action;
    }

    return { kind: "submit", text: CONTINUE_PROMPT, identity } satisfies Action;
  }

  if (!input.headless) {
    return { kind: "notify", text: notice(TURN_DONE_NOTICE, last) } satisfies Action;
  }

  return { kind: "notify", text: notice(v.source === "fallback" ? UNCONFIRMED_NOTICE : TASK_DONE_NOTICE, last) } satisfies Action;
}
