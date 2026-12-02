# Headless stall after a sub-skill's result line

Why a `--headless` build-task run stopped between design and spec, and what 3.6.1 changed.

- A headless build-task run ended its turn right after design-task printed its `RESULT: {...}` line; spec-task started only when the user typed a message (live 2.1.332, taskflow 3.5.10, 2026-12-02). Nothing was pending that could wake the session, because a headless run has no user prompt.
- Cause: the result step said the last line is exactly one plain-text line, which reads like an end-of-turn marker, and nothing told the model to continue in the same message. The later hand-offs (spec, plan, implement) did not stall because a tool call followed in the same message.
- The model then answered "not stuck" while it was idle; the state it described was the state it had skipped (observed in the same session).
- 3.6.1: design-task, spec-task and plan-task print no `RESULT:` line and no JSON; their values stay in the conversation and build-task reads them. Each result step and build-task say that a sub-skill's return is never the end of the turn. A pin in `taskflow/tests/plugin-shape.test.ts` checks the wording; the stall itself is a model-behaviour lapse, so the wording is the only guard (not verified live yet).
