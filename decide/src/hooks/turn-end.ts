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

/**
 * The completion marker: while headless is on, a task counts as done only at a turn end whose final answer holds
 * this line on its own (`hasMarker`). Every headless text names it.
 */
export const TASK_COMPLETE = "decide: task complete";

const DONE_SENTENCE = `Only when the whole task is done, end your final answer with a one-line outcome and then the line \`${TASK_COMPLETE}\`.`;

/** Follow-up prompt while headless is off: the model puts the question to the user through the question skill. */
export const ESCALATE_ASK = `Your last answer leaves an open question or decision to the user. Run the ${SKILL_REF} skill of the decide plugin now (not taskflow:decide) to put it to the user, then continue the task with the answer.`;

/** Follow-up prompt while headless is on: the question skill lets the advisor or the decider agent answer. */
export const ESCALATE_HEADLESS = `Your last answer leaves an open question or decision, but decide's headless mode is on: the user is not available. Run the ${SKILL_REF} skill of the decide plugin now (not taskflow:decide, which asks the user), then continue the task with its decisions until the task is done. ${DONE_SENTENCE}`;

/**
 * Follow-up prompt while headless is on, at a turn end without an open question or decision and without the
 * `TASK_COMPLETE` line: the model either confirms the task is done or resolves what stopped it and goes on.
 */
export const VERIFY_HEADLESS = `decide's headless mode is on and your last answer does not end with the line \`${TASK_COMPLETE}\`, so the task does not count as done. The user is not available: never hand a stop, a decision or a choice back. If the whole task is done, print a one-line outcome and then that line. Otherwise (you stopped early, a step failed or is blocked, you listed options for the user, or you are waiting for the user or for a background task): run the ${SKILL_REF} skill of the decide plugin now (not taskflow:decide, which asks the user) to decide what is open, investigate with tests or sub-agents where evidence is missing, wait for background tasks inside the turn, continue until the task is done, and then print that line. Only a permission refusal or a missing access that just the user can grant is no decision: when nothing else is left, repeat your last answer word for word, which ends the run with a notice to the user.`;

/** The refusal of an AskUserQuestion call while headless is on. */
export const ASK_DENY = `decide: headless mode is on, the user is not available. Do not call AskUserQuestion and do not run taskflow:decide (it asks the user): run the ${SKILL_REF} skill of the decide plugin for these questions and continue. ${DONE_SENTENCE}`;

/** The second line of the headless tool's answer while headless is on. */
export const HEADLESS_ON_LINE = `Decide every open question with the ${SKILL_REF} skill of the decide plugin (not taskflow:decide); never call AskUserQuestion until the task is done. ${DONE_SENTENCE}`;

/** Notification prefix: a turn ended without a question, headless off. */
export const TURN_DONE_NOTICE = "Claude finished the turn: ";

/** Notification prefix: headless on, a turn ended with the `TASK_COMPLETE` line and no open decision. */
export const TASK_DONE_NOTICE = "Headless task finished: ";

/** Notification prefix at a stop (repeat guard or runaway guard), headless off. */
export const OPEN_QUESTION_NOTICE = "Claude is waiting for your answer: ";

/** Notification prefix at a stop (repeat guard or runaway guard), headless on; also for an unconfirmed task. */
export const HEADLESS_STUCK_NOTICE = "Headless run stopped at an open question: ";

/**
 * What a main-loop turn end leads to. `escalate` submits `text` as a follow-up prompt; `question` is the identity the
 * repeat guard compares (the open paragraphs, or for `VERIFY_HEADLESS` the whole prose of the answer).
 */
export type Step = { kind: "none" } | { kind: "notify"; text: string } | { kind: "escalate"; text: string; question: string };

/** What `nextStep` decides on: the turn end and the mod's follow-up memory. */
export type TurnEnd = {
  reason: string;
  answer: string;
  headless: boolean;
  /** The headless tool turned headless on in this turn: its turn end raises no finish notification. */
  switchedOn: boolean;
  followUps: number;
  /**
   * The identities (`Step.question`) decide escalated since the last turn it did not start, oldest first; at most
   * `MAX_FOLLOW_UPS` entries.
   */
  escalated: ReadonlyArray<string>;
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

const SENTENCE_START = String.raw`(?:^|[.:!;]\s+)[*_]*`;

/**
 * The second open-decision signal besides `?`: phrases that hand a decision, a choice or the next step back to the
 * user in a statement. Matched per prose paragraph (after `stripNonProse`), ignoring case. Deliberately conservative
 * and English only: it must not hit ordinary closers ("let me know if you want changes"), negated phrasings (a
 * `NEGATOR` among the `NEGATION_WINDOW` words before the match in the same sentence: "no further decisions needed",
 * "without waiting for your approval", "this does not need your input"), "Open decisions: none" or decide's own texts
 * and skill lines. Headless on does not depend on it: a turn end without `TASK_COMPLETE` is checked by
 * `VERIFY_HEADLESS` anyway.
 */
export const DECISION_SIGNALS: ReadonlyArray<RegExp> = [
  /\bopen decisions?\b(?!\s*[:-]?\s*(?:none|n\/a)\b)/gi,
  /\bdecisions? (?:is |are )?(?:needed|required|pending)\b/gi,
  /\b(?:need|needs|require|requires) your (?:decision|input|answer|choice|approval|confirmation|go-ahead)\b/gi,
  /\b(?:awaiting|await|wait for|waiting for) your (?:decision|input|answer|reply|choice|approval|confirmation|go-ahead|call)\b/gi,
  /\bplease (?:decide|choose|pick|select)\b/gi,
  new RegExp(`${SENTENCE_START}which (?:way|option|approach|path) (?:to|do you|should|would you)\\b`, "gi"),
  new RegExp(`${SENTENCE_START}how should (?:I|we)\\b`, "gi"),
  /\b(?:it is|it's|that is|that's) your call\b/gi,
  /\blet me know (?:which|whether|how)\b/gi,
  /\b(?:you|the user) (?:need|needs|have|has) to (?:decide|choose|pick)\b/gi,
];

/** Words that negate a `DECISION_SIGNALS` match when one stands shortly before it in the same sentence. */
export const NEGATOR = /\b(?:no|not|never|nothing|none|without|zero|cannot)\b|n't\b/i;

/** How many words before a `DECISION_SIGNALS` match are checked for a `NEGATOR`. */
export const NEGATION_WINDOW = 3;

// WARNING: matched on the raw lines, not the prose: a marker in backticks is still the marker; a sentence that only mentions it is not.
const MARKER_LINE = new RegExp(`^\\s*[\`*_]*${TASK_COMPLETE}[.!]?[\`*_]*\\s*$`, "i");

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

function negated(p: string, m: RegExpMatchArray) {
  const words = (m.index ?? 0) + Math.max(0, m[0].search(/[a-z]/i));
  const sentence = p.slice(0, words).split(/[.!?;:]\s/).at(-1) ?? "";

  return NEGATOR.test(sentence.trim().split(/\s+/).slice(-NEGATION_WINDOW).join(" "));
}

const isDecision = (p: string) => DECISION_SIGNALS.some((re) => [...p.matchAll(re)].some((m) => !negated(p, m)));

/**
 * The open-decision test: every prose paragraph that matches one of `DECISION_SIGNALS`, joined like `findQuestions`.
 *
 * @param answer - The assistant's final message.
 * @returns The decision text, or "" when no paragraph hands a decision back.
 */
export function findDecisions(answer: string) {
  return paragraphs(stripNonProse(answer)).filter(isDecision).join(" / ");
}

/**
 * The test of both modes for "something is left to the user": every prose paragraph with a question (`findQuestions`)
 * or an open-decision signal (`findDecisions`), in answer order, joined with " / ". The result is also the identity of
 * "the same question" for the repeat guard.
 *
 * @param answer - The assistant's final message.
 * @returns The open text, or "".
 */
export function findOpen(answer: string) {
  return paragraphs(stripNonProse(answer))
    .filter((p) => QUESTION.test(p) || isDecision(p))
    .join(" / ");
}

/**
 * Whether the answer holds the `TASK_COMPLETE` line: a line of its own outside fenced code and `>` quotes, ignoring
 * case, wrapping backticks or emphasis and a closing `.` or `!`.
 *
 * @param answer - The assistant's final message.
 * @returns True when the model declared the task done.
 */
export function hasMarker(answer: string) {
  return stripBlocks(answer).some((line) => MARKER_LINE.test(line));
}

function withoutMarker(answer: string) {
  return answer
    .split(/\r?\n/)
    .filter((line) => !MARKER_LINE.test(line))
    .join("\n");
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
 * Decides what a main-loop turn end leads to: nothing (the user aborted), a notification, or a follow-up prompt.
 *
 * - An open question or decision (`findOpen`) escalates to the question skill in both modes. With headless on and
 *   the `TASK_COMPLETE` line present only a decision signal counts (the marker wins over a stray `?`).
 * - Headless off, nothing open: the turn-done notification.
 * - Headless on, nothing open: the finish notification only with the `TASK_COMPLETE` line; without it the
 *   `VERIFY_HEADLESS` follow-up, so an early stop, a failure or an option list is never handed back as "finished".
 * - The turn that switched headless on ends quietly when nothing is open.
 *
 * Every follow-up stops at an identity already escalated since the last user turn (repeat guard) or after `MAX_FOLLOW_UPS` consecutive
 * follow-ups (runaway guard).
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

  const marked = input.headless && hasMarker(input.answer);
  const open = marked ? findDecisions(input.answer) : findOpen(input.answer);
  // WARNING: every identity since the last user turn, not only the last one: a stuck model alternates between two answers (live run, see CLAUDE.md).
  const stopped = (identity: string) => input.escalated.includes(identity) || input.followUps >= MAX_FOLLOW_UPS;

  if (open !== "") {
    if (stopped(open)) {
      return { kind: "notify", text: notice(input.headless ? HEADLESS_STUCK_NOTICE : OPEN_QUESTION_NOTICE, open) };
    }

    return { kind: "escalate", text: input.headless ? ESCALATE_HEADLESS : ESCALATE_ASK, question: open };
  }

  if (input.switchedOn) {
    return { kind: "none" };
  }

  if (!input.headless) {
    return { kind: "notify", text: notice(TURN_DONE_NOTICE, lastParagraph(input.answer)) };
  }

  if (marked) {
    return { kind: "notify", text: notice(TASK_DONE_NOTICE, lastParagraph(withoutMarker(input.answer))) };
  }

  const identity = paragraphs(stripNonProse(input.answer)).join(" / ");

  if (stopped(identity)) {
    return { kind: "notify", text: notice(HEADLESS_STUCK_NOTICE, lastParagraph(input.answer)) };
  }

  return { kind: "escalate", text: VERIFY_HEADLESS, question: identity };
}
