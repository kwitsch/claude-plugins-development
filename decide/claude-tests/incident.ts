/**
 * The incident's final message, reconstructed with the same structure: a hard stop line, a per-task table, the
 * reason, an "Open decision for you" paragraph ending in "Which way to go:", two option bullets, "I did not ask
 * now because the run is headless." and a list of assumptions. It holds no question mark. Shared by the mod test
 * (register.test.ts) and the unit test (src/hooks/turn-end.test.ts); see the plugin's CLAUDE.md, "Why `?` alone is not
 * enough".
 */
export const INCIDENT = [
  "build-task stopped at step 4.2 (Implement): Task 8 failed, so there is no review and no PR. Tasks 1-7 are committed on `feature/decide-plugin`.",
  "",
  "| Task | State | Commit |",
  "| ---- | ----- | ------ |",
  "| 1 Scaffold | done | `a1b2c3d` |",
  "| 7 MCP server | done | `c3d4e5f` |",
  "| 8 Live check of the skills | failed | none |",
  "",
  "Why Task 8 stopped: this is the plan's own stop condition, not a code error. The plan requires that the MCP server ships the two skills, and Claude Code 2.1.341 does not list them: the init `skills` list holds neither skill although `decide-skills` is connected.",
  "",
  "**Open decision for you:** the server must ship the skills, but 2.1.341 does not list them. Which way to go:",
  "",
  "- Check whether the server's `skills/list` response or the Skills extension needs something this version expects, and fix the server.",
  "- Ship the two skills as normal plugin skills under `assets/skills/` and keep the MCP server. This contradicts the \"server ships the skills\" requirement.",
  "",
  "I did not ask now because the run is headless.",
  "",
  "Assumptions and limits:",
  "",
  "- The live check ran with `claude -p --plugin-dir decide/plugin`.",
  "- Tasks 9 and 10 depend on Task 8 and were not started.",
].join("\n");
