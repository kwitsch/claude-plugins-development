---
name: headless
description: "decide plugin: turns headless mode on or off for this session (on: open questions are decided by the advisor or a decider agent, you are notified when the task is done), or shows it."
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
   on (it names the completion line `decide: task complete`; printing that
   second line is not the completion line itself).
4. When the user's message holds a task besides the switch, continue with it
   in the same turn.

## While headless is on

- Every open question is decided with the decide plugin's resolve-questions
  skill (by the advisor, else the `decide:decider` agent), never with
  AskUserQuestion or taskflow:decide.
- Never hand a stop, a decision or a choice back to the user: an early stop,
  a failed or blocked step, a list of options or a wait for the user is an
  open decision. Decide it with resolve-questions, investigate with tests or
  sub-agents where evidence is missing, and continue.
- The task counts as finished only at a turn end whose final answer holds a
  one-line outcome and then the line `decide: task complete` on its own, with
  no open question or decision: the user is notified then (not at the end of
  the turn that switched headless on). A turn end without that line gets a
  follow-up that makes you confirm the task or continue it. So print the line
  only when the whole task is done, and do not end a turn while you still
  wait for a background task you started.
- Headless stays on for this session until `off`; `/clear` turns it off. In
  `claude -p` it is always on, and the tool answers `headless: on` even after
  `off`.
