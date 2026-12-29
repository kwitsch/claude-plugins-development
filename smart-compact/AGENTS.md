# smart-compact

- This plugin owns automatic compaction policy and disables Claude Code's built-in `autoCompact` setting while active.
- The `compact` tool queues a request for the next eligible turn end; do not call session compaction while a turn is running.
- The mid-turn hard limit never compacts inside the turn: it ends the turn by answering `turn.step` without a model request, then compacts at that turn end and sends the continue prompt.
- Headless runs (`isInteractive: false`) are never stopped mid-turn, because the continue prompt may not run there and the task would end unfinished. Claude Code also rejects `$.session.compact` there (seen with 2.1.358), so no rule compacts in a headless run.
- A turn end with background work still running is an ordinary turn end; do not track background tasks to hold a compaction back.
- The cache countdown is registered through widget-space as an infobar widget. Keep the widget contract and retry behavior compatible with widget-space.
