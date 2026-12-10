---
name: headless
description: "decide plugin: turns headless mode on or off for this session (on: open questions are decided for you, an early stop is continued, you are notified once the task is done), or shows it."
argument-hint: "[on|off]"
---

# headless: the decide plugin's headless switch

Arguments: $ARGUMENTS

1. Mode: the first word of the arguments above when it is `on` or `off`.
   When no such word arrived there (nothing, or the placeholder was not
   filled in), the `on` or `off` word of the user's message that invoked this
   skill. Otherwise `status`.
2. Call `ToolSearch(query: "select:mcp__decide__headless")`, then
   `mcp__decide__headless` with `{"mode": "<mode>"}`.
3. Print its answer verbatim: one line, plus a second line while headless is
   on.
4. When the user's message holds a task besides the switch, continue with it
   in the same turn.

## While headless is on

- Never call AskUserQuestion or taskflow:decide. When a question or a choice
  is open, write it with its options into your final answer and end the turn:
  decide decides it at the turn end and sends the decision back as the next
  prompt.
- At every turn end decide judges the final answer. An early stop or a block
  gets a prompt to continue; the user is notified once, when the task is done.
- Headless stays on for this session until `off`; `/clear` turns it off. In
  `claude -p` it is always on, and the tool answers `headless: on` even after
  `off`.
