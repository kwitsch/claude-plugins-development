import type { Question } from "../jev/types.js";

const EFFORT_LEVELS = [
  "Low: a lookup, running a known command, or a short factual answer",
  "Medium: a small, well-specified change or explanation in one place",
  "High: changes across several files, debugging with an unclear cause, or design choices",
  "Extra high: architecture, subtle concurrency or security issues, or a large ambiguous task",
  "Max: a long multi-part task needing deep, novel reasoning where mistakes are costly",
];

/** How much reasoning effort a mid-tier model needs for the request. */
export const effortQuestion: Question = {
  type: "score",
  instructions: "How much reasoning effort does a mid-tier AI coding model need to fully handle the user request in `request`? When `previous_reply` is present, `request` answers the assistant's previous reply: judge a short follow-up like 'yes' or 'do it' by the work it approves or asks about there.",
  criteria: EFFORT_LEVELS,
};

/**
 * How much reasoning effort the next model call needs, judged only by the steps in `delta` since Jev's last effort answer.
 * The text asks for the difficulty of what follows the delta: without it a tool result that states requirements or a
 * failing test scored under the {@link EFFORT_CUTS} low cut like a trivial read.
 */
export const stepEffortQuestion: Question = {
  type: "score",
  instructions: "An AI coding model works on the user request in `request` and ran its last step at reasoning effort `effort`. Judge only the new steps in `delta` (its latest text, tool calls and tool results). Rate the difficulty of the work the model must do NEXT because of them, not how simple the last tool call was: a result that states requirements, a failing test or an open design question means real reasoning follows; a passing command, a trivial read or a mechanical edit means little. How much reasoning effort does a mid-tier AI coding model need for its next step?",
  criteria: EFFORT_LEVELS,
};

/** Whether the request is a purely mechanical task. */
export const mechanicalQuestion: Question = {
  type: "noul",
  instructions: "Is the user request in `request` a purely mechanical task that needs no judgment, design or investigation?",
  criteria: {
    true: "Yes: renaming, reformatting, moving or copying, running a named command, or applying an edit spelled out exactly",
    false: "No: it needs understanding, choices, debugging, explanation or design",
  },
};
