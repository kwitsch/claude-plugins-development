---
name: resolve-questions
description: "decide plugin: puts the open questions and decisions of Claude's last answer to the user as a bullet summary plus one AskUserQuestion (with a related markdown file in the side pane), or, in headless mode, lets the advisor or a decider agent answer them. Not taskflow:decide."
---

# resolve-questions: the decide plugin's question step

This skill belongs to the decide plugin; it is not taskflow:decide. Its
procedure depends on the session's mode, and the decide plugin supplies the
right one: call the Skill tool with skill
`decide:resolve-questions-interactive` now and follow the text it loads, in
this turn. The plugin answers that call with the procedure of the current
mode, interactive or headless. When the call fails, print
`decide: resolve-questions procedure not available` and continue without it.
