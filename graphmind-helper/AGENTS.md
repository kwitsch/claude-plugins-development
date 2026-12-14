# graphmind-helper

- The MCP wrapper delegates to the `graphmind` CLI. Keep its initialization guard: only initialize inside a git worktree, outside the user's home directory, and when `graphmind which` reports that setup is needed.
- The wrapper passes through Graphmind's own MCP server; do not apply the repository's dual-era MCP implementation to that upstream server.
- Keep the function-hook mod fail-open when the CLI or Graphmind MCP tools are unavailable. The mod must not duplicate Graphmind's setup side effects.
