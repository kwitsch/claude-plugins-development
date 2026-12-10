---
name: resolve-questions-interactive
description: "decide plugin, interactive mode: puts the open questions and decisions of Claude's last answer to the user as a bullet summary plus one AskUserQuestion (with a related markdown file in the side pane), then continues the task. Not taskflow:decide."
user-invocable: false
---

# resolve-questions: the decide plugin's question step (interactive)

This skill belongs to the decide plugin; it is not taskflow:decide. Run it
inline in the conversation (never as a fork): the task goes on in the same
turn after the answer.

## 1. Collect

Read your previous answer as a whole, not only its end, and collect the open
questions the user must decide: 1 to 4 of them, each with a short `id`
(letters, digits and `-`), the question and 2 to 4 options. Each of these
counts as an open question, also without a question mark: a question; an
"open decision", "decision needed" or "which way to go" statement; a list of
options left for the user; an early stop (a failed or blocked step, a plan's
stop condition) whose next step is left open, with the ways to continue as
options (for example investigate and fix, take another approach, drop the
step); a wait for the user's go-ahead. When the answer offered no options,
derive them from the answer. Pick at most one related markdown file: an
absolute path ending in `.md` that the answer or the question names.

## 2. No open question

When the previous answer holds nothing the user must decide (only
rhetorical questions, headings or quoted text), print exactly
`decide: no open question.` and continue the task, or end the turn when the
task is done.

## 3. Summary

Print the summary once, as a markdown bullet list: one bullet per question,
plus one bullet with the file path when there is a file.

## 4. Ask the user

1. With a file: call `ToolSearch(query: "select:mcp__decide__pane")`, then
   `mcp__decide__pane` with `{"action": "open", "path": "<absolute path>"}`.
   A missing tool, a refusal or a `pane: not shown` answer changes nothing:
   the bullet list names the path.
2. One `AskUserQuestion` call with one entry per question: the question text,
   the options verbatim as choices (free text arrives as "Other"), and a
   header of at most 12 characters derived from the `id`. The answer is the
   picked option text or the "Other" text. When the call is refused, follow
   the refusal's text.
3. Whenever the pane was opened, call `mcp__decide__pane` with
   `{"action": "close"}`, also after a failed `AskUserQuestion`.

## 5. Output

Print one line per question:
`Decided <id>: <answer> (user)`

Then continue the task in the same message with these answers. Never end the
turn right after the decision lines. This skill prints no question mark, and
neither the decision lines nor the rest of the turn restate a decided
question with a question mark or as an open decision or option list: a
restated question counts as a new open question when the turn ends. End a
turn with a question only when a genuinely new question for the user
remains.
