import type { SessionMessage } from "claude-code";
import type { TurnContext } from "./transcript.js";

type StepSummary = { assistant?: string; tool?: string; input?: string; result?: string; isError?: true };

/**
 * The first `n` UTF-16 units of `text`, without a high surrogate left by the cut (a split astral character renders as U+FFFD).
 *
 * @param text - The text.
 * @param n - The length kept.
 * @returns The cut text.
 */
export const head = (text: string, n: number) => text.slice(0, n).replace(/[\uD800-\uDBFF]$/, "");

/**
 * `text` cut to `max` characters with a note of what was dropped.
 *
 * @param text - The text.
 * @param max - The maximum length kept.
 * @returns The text, clipped when longer than `max`.
 */
export const clip = (text: string, max: number) => {
  if (text.length <= max) {
    return text;
  }

  const kept = head(text, max);

  return `${kept}… [${text.length - kept.length} more chars]`;
};

const TRANSCRIPT_ONLY = /^\s*<(bash-input|bash-stdout|bash-stderr|local-command-stdout|local-command-caveat|command-name|command-message|command-args|system-reminder|task-notification)>/;

interface ToolEntry {
  tool: string;
  input: string;
  result?: string;
  isError?: true;
}

function isTranscriptOnly(text: string): boolean {
  const m = TRANSCRIPT_ONLY.exec(text);

  if (!m) {
    return false;
  }

  const close = `</${m[1]}>`;
  const end = text.lastIndexOf(close);

  if (end < 0) {
    return true;
  }

  const rest = text.slice(end + close.length).trim();

  return rest === "" || isTranscriptOnly(rest);
}

const COMMAND_ROW = /^\s*<command-message>[\s\S]*?<\/command-message>\s*<command-name>([^<]*)<\/command-name>\s*(?:<command-args>([\s\S]*)<\/command-args>\s*)?$/;

const COMPACT_SUMMARY = "This session is being continued from a previous conversation that ran out of context.";

const INTERRUPT = /^\[Request interrupted by user( for tool use)?\]$/;

function typedCommand(text: string) {
  const m = COMMAND_ROW.exec(text);
  const name = m?.[1]?.trim();

  if (!name) {
    return undefined;
  }

  const args = m?.[2]?.trim();

  return args ? `${name} ${args}` : name;
}

/**
 * The last user message that carries text and no tool results is the request; a slash command that started a turn
 * (`<command-message>` row, as a skill has) is the request as typed, not the prompt before it. A local command
 * (`<command-name>` row, as a local command has) is skipped like any transcript-only row.
 *
 * @param messages - The transcript.
 * @returns The request and the steps after it, or `undefined` without a request.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export function splitTurn(messages: ReadonlyArray<SessionMessage>): TurnContext | undefined {
  let summary: number | undefined;

  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];

    if (m.role !== "user" || m.toolResults?.length) {
      continue;
    }

    const text = m.text.trim();

    if (text === "" || INTERRUPT.test(text) || (text.startsWith("<bash-input>") && isTranscriptOnly(text))) {
      return undefined;
    }

    if (text.startsWith(COMPACT_SUMMARY)) {
      summary ??= i;

      continue;
    }

    const typed = typedCommand(m.text);

    if (typed) {
      return { request: typed, command: true, steps: messages.slice(i + 1) };
    }

    if (!isTranscriptOnly(m.text)) {
      return { request: m.text, steps: messages.slice(i + 1) };
    }
  }

  return summary === undefined ? undefined : { request: messages[summary].text, steps: messages.slice(summary + 1) };
}

/**
 * The turn's tool calls in order, with their outcomes.
 *
 * @param steps - The turn's steps.
 * @returns Every tool call of every assistant row.
 */
export function toolCalls(steps: ReadonlyArray<SessionMessage>) {
  return steps.flatMap((m) => (m.role === "assistant" ? m.toolUses : []));
}

/**
 * A compact view of the last `limit` steps for Jev's state.
 *
 * @param steps - The turn's steps.
 * @param limit - How many summaries to keep (the last ones).
 * @returns The summaries.
 */
export function summarize(steps: ReadonlyArray<SessionMessage>, limit = 8) {
  const out: Array<StepSummary> = [];

  for (let i = steps.length - 1; i >= 0 && out.length < limit; i--) {
    const m = steps[i];

    if (m.role !== "assistant") {
      continue;
    }

    const row: Array<StepSummary> = [];

    if (m.text.trim()) {
      row.push({ assistant: clip(m.text, 400) });
    }

    for (const use of m.toolUses) {
      const entry: ToolEntry = { tool: use.tool, input: clip(JSON.stringify(use.input), 300) };

      if (use.text !== undefined) {
        entry.result = clip(use.text, 400);
      }

      if (use.isError) {
        entry.isError = true;
      }

      row.push(entry);
    }

    out.unshift(...row);
  }

  return out.slice(-limit);
}

export const text = (v: unknown) => (typeof v === "string" ? v : typeof v === "object" && v !== null ? JSON.stringify(v) : String(v));
