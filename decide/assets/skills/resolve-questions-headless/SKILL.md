---
name: resolve-questions-headless
description: "decide plugin, headless mode: lets the advisor or a decider agent decide the open questions and decisions of Claude's last answer while the user is away, then continues the task until it is done. Not taskflow:decide."
user-invocable: false
---

# resolve-questions: the decide plugin's question step (headless)

This skill belongs to the decide plugin; it is not taskflow:decide. Run it
inline in the conversation (never as a fork): the advisor must see your
previous answer, and the task goes on in the same turn after the decision.

The user is not available. Never call `AskUserQuestion`, `mcp__decide__pane`
or any other skill that asks the user (taskflow:decide included).

## 1. Collect

Read your previous answer as a whole, not only its end, and collect the open
questions that are left to decide: 1 to 4 of them, each with a short `id`
(letters, digits and `-`), the question and 2 to 4 options. Each of these
counts as an open question, also without a question mark: a question; an
"open decision", "decision needed" or "which way to go" statement; a list of
options left for the user; an early stop (a failed or blocked step, a plan's
stop condition) whose next step is left open, with the ways to continue as
options (for example investigate and fix, take another approach, drop the
step); a wait for the user's go-ahead. When the answer offered no options,
derive them from the answer.

## 2. No open question

When the previous answer holds nothing to decide (only rhetorical questions,
headings or quoted text), print exactly `decide: no open question.` and
continue the task, or end the turn when the task is done, with the
completion line of step 6.

## 3. Summary

Print the summary once, as a markdown bullet list: one bullet per question.

## 4. Advisor

When the `advisor` tool is in your tool list: print the questions with their
ids and numbered options, then the line
`Headless decision: pick one option per question and give a one-line reason.`
and call `advisor()`. Take the option the advice picks per question and its
reason; `BY` is `advisor`. Questions the advice leaves without a clear pick,
or all of them when there is no `advisor` tool or the call fails, go to
step 5.

## 5. Decider agent

Call
`Agent(subagent_type: "decide:decider", description: "Headless decision", prompt: <one JSON object {"content": [<context strings>], "questions": [{"id", "question", "options", "context"}]}>)`
with only the remaining questions. Its final message is a JSON array
`[{"id", "answer", "reason"}]`; an entry counts when its `id` was asked and
its `answer` is not empty. `BY` is `decider`. When the agent is missing, the
call fails, the output does not parse or an asked id has no entry, print
`decide: no headless decision: <reason>` and pick the most conservative
option of each such question yourself, saying so; `BY` is `self`.

## 6. Output

Print one line per question:
`Decided <id>: <answer> (<BY>: <reason>)`

Then continue the task in the same message with these answers. Never end the
turn right after the decision lines. This skill prints no question mark, and
neither the decision lines nor the rest of the turn restate a decided
question with a question mark or as an open decision or option list: a
restated question counts as a new open question when the turn ends.

There is no limit on how many questions are decided over the run: decide
every new question this way, investigate with tests or sub-agents where
evidence is missing, and continue until the task is done. Never hand a stop,
a decision or a choice back to the user. When the whole task is done, end
the final answer with a one-line outcome and then the line
`decide: task complete` on its own; never print that line before.
