// oxlint-disable landmines/max-exports-per-module -- the turn-end texts: the notices, the texts the model reads from the mod, the regex question test and the cut helpers, which the mod and the tests import from this one module
/**
 * Runaway guard, the only count limit: after this many consecutive prompts decide submitted itself, it notifies
 * instead of going on. Shared by headless ON and OFF; not a decision budget.
 */
export const MAX_FOLLOW_UPS = 50;

/**
 * The longest message a notification sends: the `PushNotification` tool asks for under 200 characters (mobile
 * operating systems truncate). Counted in UTF-16 units, as the tool's input string is.
 */
export const PUSH_MAX = 200;

/**
 * Code points of the answer or question excerpt a notification carries: the longest prefix
 * (`HEADLESS_STUCK_NOTICE`, 42) plus this excerpt plus "…" is exactly `PUSH_MAX`.
 */
export const NOTICE_MAX = 157;

/** Notification prefix: a turn ended with the task done or a question answered, headless off. */
export const TURN_DONE_NOTICE = "Claude finished the turn: ";

/** Notification prefix: a turn ended before the task was done (an early stop or a block), headless off. */
export const STOPPED_NOTICE = "Claude stopped before the task was done: ";

/** Notification prefix: headless on, the judge found the task done. */
export const TASK_DONE_NOTICE = "Headless task finished: ";

/** Notification prefix: headless on, the run ended but only the regex fallback judged it (jev gave no verdict). */
export const UNCONFIRMED_NOTICE = "Headless run ended, not confirmed done: ";

/** Notification prefix: an open question that went unanswered (ask failed or refused, repeat or runaway guard), headless off. */
export const OPEN_QUESTION_NOTICE = "Claude is waiting for your answer: ";

/** Notification prefix at a stop (repeat guard or runaway guard), headless on. */
export const HEADLESS_STUCK_NOTICE = "Headless run stopped at an open question: ";

/** The refusal of an AskUserQuestion call while headless is on. */
export const ASK_DENY = "decide: headless mode is on, the user is not available. Do not call AskUserQuestion and do not run taskflow:decide (it asks the user). Write the open questions with their options into your final answer and end the turn: decide decides them and sends the decisions back.";

/** The second line of the headless tool's answer while headless is on. */
export const HEADLESS_ON_LINE = "At every turn end decide judges your final answer: open questions are decided for the user and sent back, an early stop gets a prompt to continue, and the user is notified once the task is done. Never call AskUserQuestion; end the turn with the open questions in your final answer instead.";

const FENCE = /^\s*(`{3,}|~{3,})/;

const INLINE_CODE = /(`+).*?\1/g;

const QUOTE = /^\s{0,3}>/;

// WARNING: ends before trailing ) ] ? . , ! like a GFM autolink, so the `)?` after a markdown link keeps its `?`; a `?` inside (a query string) stays in.
const URL_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/\S*[^\s)\]?.,!]/gi;

const AUTOLINK = /<[^<>\s]*:\/\/[^<>\s]*>/g;

// WARNING: only closing emphasis (* _ ~) may sit between the `?` and the whitespace: **Proceed?** counts, (why?) and "why?" do not.
const QUESTION = /\?[*_~]*(\s|$)/;

const LONE_SURROGATE = /^[\uD800-\uDFFF]$/;

/**
 * Removes what is not prose: fenced code blocks (``` and ~~~, an unclosed fence runs to the end), inline code spans,
 * whole `>` quote lines, URLs and autolinks. Each removed part becomes a space (a removed line a line holding one
 * space), so words and paragraph breaks around it survive.
 *
 * @param answer - The assistant's final message.
 * @returns The prose of the answer.
 */
export function stripNonProse(answer: string) {
  return stripBlocks(answer)
    .map((line) => line.replaceAll(INLINE_CODE, " "))
    .join("\n")
    .replaceAll(URL_PATTERN, " ")
    .replaceAll(AUTOLINK, " ");
}

function stripBlocks(answer: string) {
  const out: Array<string> = [];
  let open: string | undefined;

  for (const line of answer.split(/\r?\n/)) {
    const fence = FENCE.exec(line)?.[1];

    if (open !== undefined) {
      if (fence !== undefined && fence[0] === open[0] && fence.length >= open.length && line.trim() === fence) {
        open = undefined;
      }

      out.push(" ");

      continue;
    }

    if (fence !== undefined) {
      open = fence;

      out.push(" ");

      continue;
    }

    if (QUOTE.test(line)) {
      out.push(" ");

      continue;
    }

    out.push(line);
  }

  return out;
}

/**
 * The blank-line separated blocks of a text, trimmed, empty ones dropped.
 *
 * @param text - The text.
 * @returns The blocks.
 */
export const blocks = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== "");

/**
 * Whitespace runs collapsed to one space, trimmed.
 *
 * @param text - The text.
 * @returns The collapsed text.
 */
export const collapse = (text: string) => text.replaceAll(/\s+/g, " ").trim();

const paragraphs = (text: string) => blocks(text).map(collapse);

/**
 * The message of a thrown value.
 *
 * @param error - What was thrown.
 * @returns Its message, or its string form.
 */
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The question test of both modes: every prose paragraph holding a `?` followed by whitespace or the end, whitespace
 * collapsed, joined with " / ". The result is also the identity of "the same question" for the repeat guard.
 *
 * @param answer - The assistant's final message.
 * @returns The question text, or "" when the answer contains no question.
 */
export function findQuestions(answer: string) {
  return paragraphs(stripNonProse(answer))
    .filter((p) => QUESTION.test(p))
    .join(" / ");
}

/**
 * The last prose paragraph of an answer, for the no-question notification.
 *
 * @param answer - The assistant's final message.
 * @returns That paragraph with whitespace collapsed, or "".
 */
export function lastParagraph(answer: string) {
  return paragraphs(stripNonProse(answer)).at(-1) ?? "";
}

/**
 * The last paragraph of an answer for a notification: fenced code and quote lines removed, inline code (without its
 * backticks) and URLs kept.
 *
 * @param answer - The assistant's final message.
 * @returns That paragraph with whitespace collapsed, or "".
 */
export function noticeParagraph(answer: string) {
  return (paragraphs(stripBlocks(answer).join("\n")).at(-1) ?? "").replaceAll("`", "");
}

/**
 * The identity of an answer for the repeat guard: every paragraph outside fenced code, whitespace collapsed, inline
 * code and URLs kept, joined with " / ".
 *
 * @param text - An answer or an excerpt.
 * @returns The text, or "".
 */
export function identityOf(text: string) {
  return paragraphs(stripBlocks(text).join("\n")).join(" / ");
}

/**
 * Cuts a text to `max` code points, drops a lone surrogate at the cut and appends "…" when it cut.
 *
 * @param text - The text.
 * @param max - The code point budget.
 * @returns The text, or its first `max` code points plus "…".
 */
export function cut(text: string, max: number) {
  if (text.length <= max) {
    return text;
  }

  const points = Array.from(text);

  if (points.length <= max) {
    return text;
  }

  const kept = points.slice(0, max);
  const last = kept.at(-1);

  if (last !== undefined && LONE_SURROGATE.test(last)) {
    kept.pop();
  }

  return `${kept.join("")}…`;
}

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
