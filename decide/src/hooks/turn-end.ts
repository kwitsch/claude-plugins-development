// oxlint-disable landmines/max-exports-per-module -- the turn-end contract: the texts, the question test and nextStep, which the mod and the tests import from this one module
/**
 * The question skill's bare name, the single source of that name in every model-facing text. The session lists the
 * plugin skill as `decide:resolve-questions`; each text names "the resolve-questions skill of the decide plugin", which
 * the live check resolved to that skill. Change it here and in claude-tests/copies.ts together.
 */
export const SKILL_REF = "resolve-questions";

/** The pane tool's description; names the question skill through SKILL_REF. */
export const PANE_DESCRIPTION = `Opens a markdown file in decide's side pane, or closes the pane. For decide's ${SKILL_REF} skill.`;

/**
 * Runaway guard, the only count limit: after this many consecutive follow-up prompts decide submitted itself, it
 * notifies instead of escalating again. Shared by headless ON and OFF; not a decision budget.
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

/** Follow-up prompt while headless is off: the model puts the question to the user through the question skill. */
export const ESCALATE_ASK = `Your last answer contains an open question for the user. Run the ${SKILL_REF} skill of the decide plugin now (not taskflow:decide) to put it to the user, then continue the task with the answer.`;

/** Follow-up prompt while headless is on: the question skill lets the advisor or the decider agent answer. */
export const ESCALATE_HEADLESS = `Your last answer contains an open question, but decide's headless mode is on: the user is not available. Run the ${SKILL_REF} skill of the decide plugin now (not taskflow:decide, which asks the user), then continue the task with its decisions until the task is done.`;

/** The refusal of an AskUserQuestion call while headless is on. */
export const ASK_DENY = `decide: headless mode is on, the user is not available. Do not call AskUserQuestion and do not run taskflow:decide (it asks the user): run the ${SKILL_REF} skill of the decide plugin for these questions and continue.`;

/** The second line of the headless tool's answer while headless is on. */
export const HEADLESS_ON_LINE = `Decide every open question with the ${SKILL_REF} skill of the decide plugin (not taskflow:decide); never call AskUserQuestion until the task is done.`;

/** Notification prefix: a turn ended without a question, headless off. */
export const TURN_DONE_NOTICE = "Claude finished the turn: ";

/** Notification prefix: a turn ended without a question, headless on (the task counts as done). */
export const TASK_DONE_NOTICE = "Headless task finished: ";

/** Notification prefix at a stop (repeat guard or runaway guard), headless off. */
export const OPEN_QUESTION_NOTICE = "Claude is waiting for your answer: ";

/** Notification prefix at a stop (repeat guard or runaway guard), headless on. */
export const HEADLESS_STUCK_NOTICE = "Headless run stopped at an open question: ";

/** What a main-loop turn end leads to. */
export type Step = { kind: "none" } | { kind: "notify"; text: string } | { kind: "escalate"; text: string; question: string };

/** What `nextStep` decides on: the turn end and the mod's follow-up memory. */
export type TurnEnd = {
  reason: string;
  answer: string;
  headless: boolean;
  /** The headless tool turned headless on in this turn: its turn end raises no finish notification. */
  switchedOn: boolean;
  followUps: number;
  lastEscalated: string | undefined;
};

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

    out.push(line.replaceAll(INLINE_CODE, " "));
  }

  return out.join("\n").replaceAll(URL_PATTERN, " ").replaceAll(AUTOLINK, " ");
}

function paragraphs(text: string) {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.replaceAll(/\s+/g, " ").trim())
    .filter((p) => p !== "");
}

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
 * Cuts a text to `max` code points, drops a lone surrogate at the cut and appends "…" when it cut.
 *
 * @param text - The text.
 * @param max - The code point budget.
 * @returns The text, or its first `max` code points plus "…".
 */
export function cut(text: string, max: number) {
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

/**
 * Decides what a main-loop turn end leads to: nothing (the user aborted), a notification, or a follow-up prompt that
 * runs the question skill. Stops escalating at an identical repeated question (repeat guard) or after
 * `MAX_FOLLOW_UPS` consecutive follow-ups (runaway guard). The turn that switched headless on ends without the
 * finish notification.
 *
 * @param input - The turn end and the mod's follow-up memory.
 * @returns The step register.ts performs.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- Step is the contract register.ts switches on
export function nextStep(input: TurnEnd): Step {
  if (input.reason === "aborted") {
    return { kind: "none" };
  }

  if (input.reason !== "answer") {
    return { kind: "notify", text: `Turn ended: ${input.reason}.` };
  }

  const question = findQuestions(input.answer);

  if (question === "") {
    return input.switchedOn ? { kind: "none" } : { kind: "notify", text: notice(input.headless ? TASK_DONE_NOTICE : TURN_DONE_NOTICE, lastParagraph(input.answer)) };
  }

  if (question === input.lastEscalated || input.followUps >= MAX_FOLLOW_UPS) {
    return { kind: "notify", text: notice(input.headless ? HEADLESS_STUCK_NOTICE : OPEN_QUESTION_NOTICE, question) };
  }

  return { kind: "escalate", text: input.headless ? ESCALATE_HEADLESS : ESCALATE_ASK, question };
}
