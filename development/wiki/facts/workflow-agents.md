# Workflow agents and skills

What a skill does when a Workflow-tool agent runs it: which skills return their result there, and what a forked skill's own sub-agents do to the shared working tree, and which bundled skills a model cannot start at all.

## Skills inside a workflow agent

- An inline skill (no `context: fork`; seen with the bundled `simplify` and `ponytail:ponytail-review`) runs in the workflow agent's own context and its result is there (live 2.1.332).
- A forked skill (`context: fork`; seen with the bundled `code-review`) in a workflow agent started with a `schema` sometimes answers into the agent's `StructuredOutput` tool: the Skill tool result is then only "Skill execution completed" and the report is lost. With a schema 3 of 7 workflow jobs failed this way, and in every failure the fork's tool list named `StructuredOutput`; without a schema 0 of 13 (live 2.1.332, 2026-11-28). The schema is the likely cause, not a proven one.
- The same forked-skill call returned its full report from the main session and from Agent-tool subagents (`general-purpose`, and a plugin agent without the `Agent` tool): the Agent-tool subagents ran at level `medium`, the main-session call at `high` (live 2.1.332).
- A job that runs a forked skill therefore runs without a `schema` and parses its answer itself: taskflow's handling is in [review-task.md](../plugins/taskflow/design/review-task.md).

## Forked skills and the working tree

- The bundled `code-review`, given a branch target, has `general-purpose` sub-agents (spawn depth 2) that run `git checkout -q --detach <target>` in the shared working tree; HEAD can be left detached for the caller (live 2.1.332; the evidence and what it does not cover are in [review-task.md](../plugins/taskflow/design/review-task.md)). A caller that commits afterwards must check `git branch --show-current` first: taskflow's guard is in [review-task.md](../plugins/taskflow/design/review-task.md).

## Bundled /ship and /steward

- The Skill tool cannot start steward: it answers "Unknown skill: steward" (live 2.1.332, 2026-11-29). For /ship the probe used the display alias `ship`, which the skill list shows as `ship-local (ship)`; the Skill name `ship-local` was not probed.
- `claude -p` does not start them: "Nothing started. Claude Code's built-in /steward doesn't start in this kind of session." (live 2.1.332, 2026-11-29).
- Background sessions do not start them (docs: code.claude.com/docs/en/ship-command).
- They work on GitHub pull requests only (docs: code.claude.com/docs/en/ship-command).
- So only a user typing the command in an interactive session starts them, and a skill can only tell the user to type it (live 2.1.332, 2026-11-29; docs: code.claude.com/docs/en/ship-command): taskflow's handling is in [workflows.md](../plugins/taskflow/design/workflows.md).
