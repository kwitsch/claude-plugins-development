# smart-compact

- This plugin owns the automatic compaction policy. An interactive session switches the built-in auto-compact off with `DISABLE_AUTO_COMPACT` for its own process and never writes the `autoCompact` setting.
- The `compact` tool queues a request for the next eligible turn end; do not call session compaction while a turn is running.
- The mid-turn hard limit never compacts inside the turn: it ends the turn by answering `turn.step` without a model request, then compacts at that turn end and sends the continue prompt.
- Headless runs (`isInteractive: false`): the engine rejects `$.session.compact`, and it drops a queued `/compact` once the host has ended its input, so never end a turn there to compact. The mod only moves the built-in auto-compact's limit (`CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`): the engine checks it before `turn.step` is raised, so a step sets the hard limit and a turn end the weak one. The limit acts on subagents too: keep it at the hard limit while any runs. 200K models ignore it unless `CLAUDE_CODE_AUTO_COMPACT_WINDOW` is set.
- A turn end with background work still running is an ordinary turn end; do not track background tasks to hold a compaction back.
- The cache countdown is registered through widget-space as an infobar widget. Keep the widget contract and retry behavior compatible with widget-space.
