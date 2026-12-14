# jev-api

- The server's public API is the `request` tool (`mcp__plugin_jev-api_jev__request`). jevfort and taskflow depend on its name, input, and JSON-array answer text; preserve that contract or update all consumers together.
- Errors use `request: <reason>` text and `isError`; successful answers are JSON arrays in text, not `structuredContent`.
- Resolve URLs and credentials from the server's environment, never from tool input. Redact secrets and endpoint details from errors.
- The server uses the official MCP SDK in modern-only mode; it intentionally rejects legacy `initialize` requests.
- Live tests require explicit environment opt-in. Keep default test runs offline and never commit endpoints or credentials.
