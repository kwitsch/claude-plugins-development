# decide

Makes every turn end of the main conversation visible to you. When Claude's final answer contains a question, decide puts it to you as a short bullet summary plus one structured question, with a related markdown file in a side pane; any other turn end raises a native notification. With headless mode on, the advisor (or a decider agent) answers every new question for you until the task is done, and you are notified then.

## Install

```text
/plugin install decide@kwitsch-plugins
```

## Skills

| Skill                      | What it does                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `decide:resolve-questions` | Started by decide after a turn whose final answer contains a question. Headless off: prints the open questions as bullets, opens a related `.md` file in the side pane, asks you through one `AskUserQuestion`, closes the pane and continues. Headless on: lets the `advisor` tool decide, else the `decide:decider` agent, and continues. Not taskflow's `decide`. |
| `decide:headless`          | `/decide:headless on` or `/decide:headless off` switches headless mode for this session; without an argument it shows the mode. Survives compaction and resume; `/clear` turns it off.                                                                                                                                                                               |

Both skills ship as normal plugin skills. The plugin's own MCP server (`decide-skills`, 2026-07-28 MCP protocol only) serves the same two files through the MCP Skills extension (`skills/list`, `skills/get`, `resources/read`, with digests). Claude Code 2.1.341 connects to that server but does not load MCP-served skills (the client gates them by feature flag, organisation policy and model), so the plugin skills are the ones you use today. A client that enables MCP-served skills may list both copies.

## How a turn end is handled

- Headless off, the final answer contains a question: decide sends a follow-up prompt that runs `resolve-questions`; you answer in one `AskUserQuestion`, and Claude continues with your answer.
- Headless off, no question: a notification "Claude finished the turn: …" with the end of the answer.
- Headless on, a question: the follow-up prompt runs `resolve-questions`, which lets the advisor (or the `decide:decider` agent when there is no advisor) decide; Claude continues. Every new question is decided this way, with no limit on the number of decisions. `AskUserQuestion` calls are refused while headless is on, and no side pane opens. The decider agent always runs in the foreground, so its decision arrives within the same turn.
- Headless on, no question: the task counts as done, a notification "Headless task finished: …".
- A turn you interrupt raises nothing; a turn that ends on an API error or a refusal notifies "Turn ended: error." or "Turn ended: refusal.".

Notifications go through your own notification channel (Claude Code's `preferredNotifChannel`), titled `decide`.

## The question test

A final answer contains a question when some paragraph of it holds a `?` followed by a space, a line break or the end of the text; closing emphasis marks (`*`, `_`, `~`) may sit between them, so `**Proceed?**` counts. Ignored: `?` inside fenced code blocks, inline code, `>` quote lines, URLs and `<…://…>` autolinks, and a `?` directly followed by another character (`a?b`, `(really?)`, `"why?"`). A URL ends before trailing `)`, `]`, `?`, `.`, `,` or `!`, so a question that ends in a link (`[the guide](https://x.dev/a)?`) counts, while a `?` inside a URL (`https://x.dev/a?b=1`) does not. Only the final message of a turn is tested, not text Claude printed before its last tool call. A question without a `?` is not detected (you get the plain turn-end notification). A rhetorical question or a heading ending in `?` costs one follow-up turn: the skill then answers `decide: no open question.` and the next turn end notifies normally.

## When decide stops asking

decide escalates every new question. It stops, notifies you and waits for your next prompt in two cases:

- the identical question (the same question text) comes back after decide already escalated it, the routine stop;
- 50 follow-up prompts in a row were sent by decide without a turn it did not start in between, a runaway guard for a question that keeps changing its wording without converging.

The notification reads "Claude is waiting for your answer: …" (headless off) or "Headless run stopped at an open question: …" (headless on). The headless mode stays as it is; your next prompt resets the count, and the next question is escalated again.

## Side pane

When a question names an absolute path of a markdown file (`.md`, at most 1 MiB, a regular file, not a link), `resolve-questions` shows it in decide's side pane while you answer and closes the pane afterwards. A pane Claude opens on its own needs a terminal at least 144 columns wide (110 once you opened it yourself); narrower terminals get no pane, and the bullet list names the path instead. Text beyond 100,000 characters is cut with a closing note.

## Limitations

- The mod tools `headless` and `pane` (`mcp__decide__headless`, `mcp__decide__pane`) run without Claude Code's permission check; they only switch the mode and display a file Claude can read anyway.
- Headless mode handles questions only: permission dialogs, plan approvals and other prompts of Claude Code still ask you.
- "Headless task finished" fires at any turn end without a question, also when the turn ends while a background task (a background agent or shell) is still running; when that task reports back, a later turn end without a question notifies again. Claude is told not to end a turn while it waits for one, which reduces but does not remove this. decide's own decider agent is kept in the foreground for this reason.
- In `claude -p`: `AskUserQuestion` is disabled, so headless off does not work there; headless on works on a best-effort basis (at a stop the run ends after that turn). There is no notification surface, so no notification is shown.
- The headless mode does not survive `/clear` or a new conversation.

## With taskflow and rc-enhancement

- taskflow's `decide` skill (`taskflow:decide`) is a different skill: it does not read decide's headless mode and asks you through `AskUserQuestion`. decide's prompts name `resolve-questions` and exclude `taskflow:decide`; while headless is on, an `AskUserQuestion` from `taskflow:decide` is refused with a message that points to `resolve-questions`.
- rc-enhancement blocks an answer that ends in a question once and makes Claude rewrite it; decide then tests the rewritten answer, and a rewrite that still holds a question is handled by decide as well. While headless is on, rc-enhancement's push towards `AskUserQuestion` is refused by decide in the same way.
