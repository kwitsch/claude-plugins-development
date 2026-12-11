import { cut } from "./text/chars.js";

/** The prefixes of decide's notifications, by the turn end that raises them. */
export const NOTICE = {
  /** A turn ended with the task done or a question answered, headless off. */
  turnDone: "Claude finished the turn: ",
  /** A turn ended before the task was done (an early stop or a block), headless off. */
  stopped: "Claude stopped before the task was done: ",
  /** Headless on, the judge found the task done. */
  taskDone: "Headless task finished: ",
  /** Headless on, the run ended but only the regex fallback judged it (jev gave no verdict). */
  unconfirmed: "Headless run ended, not confirmed done: ",
  /** An open question that went unanswered (ask failed or refused, repeat or runaway guard), headless off. */
  openQuestion: "Claude is waiting for your answer: ",
  /** A stop at the repeat or runaway guard, headless on. */
  headlessStuck: "Headless run stopped at an open question: ",
} as const;

/**
 * The longest message a notification sends: the `PushNotification` tool asks for under 200 characters (mobile
 * operating systems truncate). Counted in UTF-16 units, as the tool's input string is.
 */
export const PUSH_MAX = 200;

/**
 * Code points of the answer or question excerpt a notification carries: the longest prefix
 * (`NOTICE.headlessStuck`, 42) plus this excerpt plus "…" is exactly `PUSH_MAX`.
 */
export const NOTICE_MAX = 157;

/**
 * A notification message: the prefix plus the excerpt cut to `NOTICE_MAX` code points, cut further while the whole
 * message is longer than `PUSH_MAX` UTF-16 units (characters outside the BMP count twice there).
 *
 * @param prefix - The notice prefix.
 * @param body - The answer or question excerpt.
 * @returns At most `PUSH_MAX` UTF-16 units, no lone surrogate.
 */
export function notice(prefix: string, body: string) {
  let text = prefix + cut(body, NOTICE_MAX);

  for (let max = NOTICE_MAX - 1; text.length > PUSH_MAX && max >= 0; max--) {
    text = prefix + cut(body, max);
  }

  return text;
}

/**
 * Whether a `PushNotification` call reached the user: true when `pushSent` or `localSent` is true; else false for a
 * refusal (`deny`), a tool error, a result naming a `disabledReason`, or one that reports both `pushSent` and
 * `localSent` without either being true.
 *
 * @param answer - What `$.tool.call` resolved to.
 * @returns True when the notification counts as sent.
 */
export function pushDelivered(answer: unknown) {
  if (typeof answer !== "object" || answer === null || ("deny" in answer && answer.deny !== undefined) || ("isError" in answer && answer.isError === true)) {
    return false;
  }

  const result = "result" in answer ? answer.result : undefined;

  if (typeof result !== "object" || result === null) {
    return true;
  }

  if (("pushSent" in result && result.pushSent === true) || ("localSent" in result && result.localSent === true)) {
    return true;
  }

  return !("disabledReason" in result && result.disabledReason !== undefined) && !("pushSent" in result && "localSent" in result);
}
