# smart-compact

- This plugin owns automatic compaction policy and disables Claude Code's built-in `autoCompact` setting while active.
- The `compact` tool queues a request for the next eligible turn end; do not call session compaction while a turn is running.
- The mid-turn hard limit never compacts inside the turn: it ends the turn by answering `turn.step` without a model request, then compacts at that turn end and sends the continue prompt.
- Headless runs (`isInteractive: false`): the engine rejects `$.session.compact`, so compact with `$.command.run({ command: "compact" })`. Never compact behind the last answer, the run's result would be empty; the weak limit is caught up on at the first step of the next turn.
- A headless session serves prompts before a queued command. Send the continue prompt only after the compaction, and end any turn that starts in between without a model request (`holdsTurn`).
- A turn end with background work still running is an ordinary turn end; do not track background tasks to hold a compaction back.
- The cache countdown is registered through widget-space as an infobar widget. Keep the widget contract and retry behavior compatible with widget-space.
