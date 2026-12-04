---
paths:
  - "hooks.template.json"
  - "src/mcp/hook-inputs.d.ts"
  - "src/mcp/server.ts"
  - "src/mcp/format.ts"
---

# Hook-input contract

- `hooks.template.json` is hand-written and is the hook-input contract; `src/mcp/hook-inputs.d.ts` is generated from its `mcp_tool` `input` templates (`claude-code-hook-types`). Never edit the `.d.ts`.
- One input shape per tool.
- Every `${…}` must be a real input field of its event and matcher tools; no build step checks it, review it by hand.
