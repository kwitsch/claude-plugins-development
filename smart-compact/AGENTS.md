# smart-compact

- This plugin owns automatic compaction policy and disables Claude Code's built-in `autoCompact` setting while active.
- The `compact` tool queues a request for the next eligible turn end; do not call session compaction while a turn is running.
- The cache countdown is registered through widget-space as an infobar widget. Keep the widget contract and retry behavior compatible with widget-space.
