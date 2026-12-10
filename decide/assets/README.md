# decide

Makes every turn end of the main conversation visible to you. When Claude's final answer contains a question or hands a decision back to you ("Open decision for you: … Which way to go:"), decide puts it to you as a short bullet summary plus one structured question, with a related markdown file in a side pane; any other turn end raises a notification through Claude Code's `PushNotification` tool. With headless mode on, the advisor (or a decider agent) answers every new question and decision for you, an early stop is sent back to Claude to resolve, and you are notified only once Claude declares the whole task done. In `claude -p` headless mode is always on.

## Install

```text
/plugin install decide@kwitsch-plugins
```

## Skills

| Skill                      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `decide:resolve-questions` | Started by decide after a turn whose final answer contains a question or an open decision (headless on: also after an early stop). Headless off: prints the open questions as bullets, opens a related `.md` file in the side pane, asks you through one `AskUserQuestion`, closes the pane and continues. Headless on: lets the `advisor` tool decide, else the `decide:decider` agent, and continues. Not taskflow's `decide`. |
| `decide:headless`          | `/decide:headless on` or `/decide:headless off` switches headless mode for this session; without an argument it shows the mode. Survives compaction and resume; `/clear` turns it off. The turn that switches it on ends without a notification.                                                                                                                                                                                 |

`resolve-questions` has one text per mode, and decide picks it, so the text never checks the mode itself: `decide:resolve-questions` is the entry point, and decide answers every call of it with `decide:resolve-questions-interactive` or `decide:resolve-questions-headless` (two plugin skills hidden from the `/` menu) for the session's current mode. decide's own MCP server (`decide-skills`, 2026-07-28 MCP protocol only) also serves the current mode's text as the MCP skill `decide-skills:resolve-questions`, and tells the client when the mode changes. Claude Code loads skills from MCP servers only in interactive sessions (terminal, VS Code, Desktop; not `claude -p`), signed in with `/login` on Pro, Max or Ultra (Team and Enterprise only when the organisation sets `disableDirectMcpSkills` to `false`), on a recent model and without a custom API endpoint or key helper; see [Requirements for skills from MCP servers](https://code.claude.com/docs/en/mcp.md#requirements-for-skills-from-mcp-servers). Where they load, both entries lead to the same text.

## How a turn end is handled

- Headless off, the final answer contains a question or an open decision: decide sends a follow-up prompt that runs `resolve-questions`; you answer in one `AskUserQuestion`, and Claude continues with your answer.
- Headless off, nothing open: a notification "Claude finished the turn: …" with the end of the answer.
- Headless on, a question or an open decision: the follow-up prompt runs `resolve-questions`, which lets the advisor (or the `decide:decider` agent when there is no advisor) decide; Claude continues. Every new question is decided this way, with no limit on the number of decisions. `AskUserQuestion` calls are refused while headless is on, and no side pane opens. The decider agent always runs in the foreground, so its decision arrives within the same turn.
- Headless on, the task is done: Claude ends its final answer with a one-line outcome and the line `decide: task complete` (every headless prompt of decide tells it so). Only then you get "Headless task finished: …" with that outcome. The line counts when it stands on its own line, not inside a code block or a `>` quote; a stray `?` next to it does not stop the finish, an open decision does.
- Headless on, nothing open and no `decide: task complete` line (an early stop, a failed or blocked step, an option list, a wait for you, or a task simply not confirmed): decide sends a verification prompt. Claude either confirms the task with the line or decides what is open with `resolve-questions`, investigates with tests or sub-agents and continues. A permission refusal or missing access that only you can grant is the one case Claude is told to stop on: it repeats its last answer, and decide notifies "Headless run stopped at an open question: …".
- The turn in which headless is switched on (`/decide:headless on`) raises no "Headless task finished" notification and no verification prompt when nothing is open; `/decide:headless off` ends with the normal "Claude finished the turn: …".
- A turn you interrupt raises nothing; a turn that ends on an API error or a refusal notifies "Turn ended: error." or "Turn ended: refusal.".
- In `claude -p` (no person at the prompt) headless mode is always on, whatever the stored mode: a question is decided by the advisor or the decider agent, `AskUserQuestion` is refused, no side pane opens, and the run ends with "Headless task finished: …" once Claude printed `decide: task complete`. A run whose first answer lacks that line takes one more turn (the verification prompt), and its answer (a one-line outcome and `decide: task complete`) follows the first one in the output. `/decide:headless` answers `headless: on` there, also after `off`.
- When decide cannot read the stored headless mode, it counts as off (in `claude -p`: on).

Notifications go through Claude Code's built-in `PushNotification` tool, at most 200 characters (the excerpt of the answer or question is cut to fit). When that tool reports the notification unsent (no push transport, push turned off, or you are at the terminal) or fails, decide shows it through your own notification channel instead (Claude Code's `preferredNotifChannel`), titled `decide`.

## The question test

A final answer contains a question when some paragraph of it holds a `?` followed by a space, a line break or the end of the text; closing emphasis marks (`*`, `_`, `~`) may sit between them, so `**Proceed?**` counts. Ignored: `?` inside fenced code blocks, inline code, `>` quote lines, URLs and `<…://…>` autolinks, and a `?` directly followed by another character (`a?b`, `(really?)`, `"why?"`). A URL ends before trailing `)`, `]`, `?`, `.`, `,` or `!`, so a question that ends in a link (`[the guide](https://x.dev/a)?`) counts, while a `?` inside a URL (`https://x.dev/a?b=1`) does not. Only the final message of a turn is tested, not text Claude printed before its last tool call. A rhetorical question or a heading ending in `?` costs one follow-up turn: the skill then answers `decide: no open question.` and the next turn end notifies normally.

A paragraph also counts, without any `?`, when it hands a decision back in one of these phrasings (English, case ignored, same parts ignored as above): "open decision", "decision needed / required / pending", "needs your decision / input / answer / approval / confirmation / go-ahead", "awaiting / waiting for your …", "please decide / choose / pick / select", a sentence starting "Which way / option / approach to …" or "How should I / we …", "it's your call", "let me know which / whether / how", "you need to decide / choose / pick". Ordinary closers ("let me know if you want changes"), "Open decisions: none" and a phrase with "no", "not", "never", "nothing", "none", "without", "zero", "cannot" or "…n't" among the three words before it in the same sentence ("no further decisions needed", "without waiting for your approval", "this does not need your input") do not count. Other wording without a `?` is not detected while headless is off (you get the plain turn-end notification); with headless on it does not matter, as only `decide: task complete` finishes a task.

## When decide stops asking

decide escalates every new question. It stops, notifies you and waits for your next prompt in two cases:

- the identical question (the same question text), or with headless on the identical unconfirmed answer, comes back after decide already escalated it since your last prompt, the routine stop;
- 50 follow-up prompts in a row were sent by decide without a turn it did not start in between, a runaway guard for a question that keeps changing its wording without converging.

The notification reads "Claude is waiting for your answer: …" (headless off) or "Headless run stopped at an open question: …" (headless on). The headless mode stays as it is; your next prompt resets the count, and the next question is escalated again.

## Side pane

When a question names an absolute path of a markdown file (`.md`, at most 1 MiB, a regular file, not a link), `resolve-questions` shows it in decide's side pane while you answer and closes the pane afterwards. A pane Claude opens on its own needs a terminal at least 144 columns wide (110 once you opened it yourself); narrower terminals get no pane, and the bullet list names the path instead. Text beyond 100,000 characters is cut with a closing note.

## Limitations

- The mod tools `headless` and `pane` (`mcp__decide__headless`, `mcp__decide__pane`) run without Claude Code's permission check; they only switch the mode and display a file Claude can read anyway.
- The MCP server's tool `skill_mode` is how decide tells the server the current mode; Claude can see it, but it changes only which text the server serves until decide's next report, no setting.
- Claude's skill list shows the two per-mode texts beside `decide:resolve-questions`; whichever Claude calls, decide runs the one of the current mode.
- Headless mode handles questions only: permission dialogs, plan approvals and other prompts of Claude Code still ask you.
- "Headless task finished" trusts Claude's `decide: task complete` line: decide cannot check the work itself. Claude is told to print it only when the whole task is done and to wait for its own background tasks inside the turn; a model that prints it early still ends the run. decide's own decider agent is kept in the foreground.
- Each headless task without the line costs one verification turn; a model that keeps answering without it is stopped by the guards above (identical answer, or 50 follow-ups).
- In `claude -p` a stop ends the run after that turn. Without a push transport `PushNotification` reports `no_transport` there and the fallback has no surface, so no notification is shown.
- When you switch headless on and give a task in the same message, that turn ends quietly unless it leaves a question or an open decision: a task finished in that turn gets no "Headless task finished" notification, and an early stop in that turn without a question or a decision phrase gets no verification prompt either. Switch headless on in its own message to avoid both.
- A turn that ends on an API error or a refusal stops a headless run with "Turn ended: …"; decide does not resubmit it.
- In text-mode `claude -p` the output holds the answers of every turn, so a run that needed the verification prompt prints its first answer and then the outcome line and `decide: task complete`.
- The headless mode does not survive `/clear` or a new conversation.

## With taskflow and rc-enhancement

- taskflow's `decide` skill (`taskflow:decide`) is a different skill: it does not read decide's headless mode and asks you through `AskUserQuestion`. decide's prompts name `resolve-questions` and exclude `taskflow:decide`; while headless is on, an `AskUserQuestion` from `taskflow:decide` is refused with a message that points to `resolve-questions`.
- rc-enhancement blocks an answer that ends in a question once and makes Claude rewrite it; decide then tests the rewritten answer, and a rewrite that still holds a question is handled by decide as well. While headless is on, rc-enhancement's push towards `AskUserQuestion` is refused by decide in the same way.
