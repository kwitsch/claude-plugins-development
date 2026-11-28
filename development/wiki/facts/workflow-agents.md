# Workflow agents and skills

What a skill does when a Workflow-tool agent runs it: which skills return their result there, and what a forked skill's own sub-agents do to the shared working tree.

## Skills inside a workflow agent

- An inline skill (no `context: fork`; seen with the bundled `simplify` and `ponytail:ponytail-review`) runs in the workflow agent's own context and its result is there (live 2.1.332).
- A forked skill (`context: fork`; seen with the bundled `code-review`) in a workflow agent started with a `schema` sometimes answers into the agent's `StructuredOutput` tool: the Skill tool result is then only "Skill execution completed" and the report is lost. 3 of 7 such jobs failed this way, and in every failure the fork's tool list named `StructuredOutput`; without a `schema` 0 of 12 jobs failed (live 2.1.332, 2026-11-28). The schema is the likely cause, not a proven one.
- The same forked-skill call returned its full report from the main session and from Agent-tool subagents (`general-purpose`, and a plugin agent without the `Agent` tool), at level `medium` (live 2.1.332).
- A job that runs a forked skill therefore runs without a `schema` and parses its answer itself: taskflow's handling is in [review-task.md](../plugins/taskflow/design/review-task.md).

## Forked skills and the working tree

- The bundled `code-review`, given a branch target, has `general-purpose` sub-agents (spawn depth 2) that run `git checkout -q --detach <target>` in the shared working tree; HEAD is left detached for the caller, also when the target is the branch already checked out (live 2.1.332, seen in two transcripts and in unexplained reflog checkouts during review runs). A caller that commits afterwards must check `git branch --show-current` first: taskflow's guard is in [review-task.md](../plugins/taskflow/design/review-task.md).
