---
name: resolve-questions
description: "decide plugin: puts the open questions and decisions of Claude's last answer to the user as a bullet summary plus one AskUserQuestion (with a related markdown file in the side pane), or, in headless mode, lets the advisor or a decider agent answer them. Not taskflow:decide."
---

# resolve-questions: the decide plugin's question step

This skill belongs to the decide plugin; it is not taskflow:decide. Run it
inline in the conversation (never as a fork): the advisor must see your
previous answer, and the task goes on in the same turn after the decision.

## 1. Mode

Call `ToolSearch(query: "select:mcp__decide__headless,mcp__decide__pane")`,
then `mcp__decide__headless` with `{"mode": "status"}`. `HEADLESS` is set
when its answer starts with `headless: on`. A missing tool, a refusal or any
other answer means interactive mode.

## 2. Collect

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

## 3. No open question

When the previous answer holds nothing the user must decide (only
rhetorical questions, headings or quoted text), print exactly
`decide: no open question.` and continue the task, or end the turn when the
task is done (in `HEADLESS`: with the completion line of step 8).

## 4. Summary

Print the summary once, as a markdown bullet list: one bullet per question,
plus one bullet with the file path when there is a file.

## 5. Interactive (not `HEADLESS`)

1. With a file: call `mcp__decide__pane` with
   `{"action": "open", "path": "<absolute path>"}`. A refusal or a
   `pane: not shown` answer changes nothing: the bullet list names the path.
2. One `AskUserQuestion` call with one entry per question: the question text,
   the options verbatim as choices (free text arrives as "Other"), and a
   header of at most 12 characters derived from the `id`. The answer is the
   picked option text or the "Other" text; `BY` is `user`.
3. Whenever the pane was opened, call `mcp__decide__pane` with
   `{"action": "close"}`, also after a failed `AskUserQuestion`.

Then step 8.

## 6. Headless: advisor

In `HEADLESS` never call `AskUserQuestion`, `mcp__decide__pane` or any other
skill that asks the user (taskflow:decide included). When the `advisor` tool
is in your tool list: print the questions with their ids and numbered
options, then the line
`Headless decision: pick one option per question and give a one-line reason.`
and call `advisor()`. Take the option the advice picks per question and its
reason; `BY` is `advisor`. Questions the advice leaves without a clear pick,
or all of them when there is no `advisor` tool or the call fails, go to
step 7.

## 7. Headless: decider agent

Call
`Agent(subagent_type: "decide:decider", description: "Headless decision", prompt: <one JSON object {"content": [<context strings>], "questions": [{"id", "question", "options", "context"}]}>)`
with only the remaining questions. Its final message is a JSON array
`[{"id", "answer", "reason"}]`; an entry counts when its `id` was asked and
its `answer` is not empty. `BY` is `decider`. When the agent is missing, the
call fails, the output does not parse or an asked id has no entry, print
`decide: no headless decision: <reason>` and pick the most conservative
option of each such question yourself, saying so; `BY` is `self`.

## 8. Output

Print one line per question:
`Decided <id>: <answer> (<BY>: <reason>)`

Then continue the task in the same message with these answers. Never end the
turn right after the decision lines. This skill prints no question mark, and
neither the decision lines nor the rest of the turn restate a decided
question with a question mark or as an open decision or option list: a
restated question counts as a new open question when the turn ends. End a
turn with a question only when a genuinely new question for the user
remains.

In `HEADLESS` there is no limit on how many questions are decided over the
run: decide every new question this way, investigate with tests or
sub-agents where evidence is missing, and continue until the task is done.
Never hand a stop, a decision or a choice back to the user. When the whole
task is done, end the final answer with a one-line outcome and then the line
`decide: task complete` on its own; never print that line before.
