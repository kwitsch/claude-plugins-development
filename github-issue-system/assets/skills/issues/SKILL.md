---
name: issues
description: "github-issue-system plugin: turns the issue loop for this repository on or off (on: your open bug and enhancement issues are built in background sessions, their pull requests reviewed and the approved ones merged), or shows the ticket overview."
argument-hint: "[on|off|status]"
disable-model-invocation: true
---

# issues: the github-issue-system switch

Arguments: $ARGUMENTS

1. Mode: the first word of the arguments above when it is `on`, `off` or
   `status`. When no such word arrived there (nothing, or the placeholder was
   not filled in), the `on`, `off` or `status` word of the user's message that
   invoked this skill. Otherwise `status`.
2. Call `ToolSearch(query: "select:mcp__github-issue-system__issues")`, then
   `mcp__github-issue-system__issues` with `{"mode": "<mode>"}`.
3. Print its answer verbatim.
