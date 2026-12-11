export interface Dict {
  // oxlint-disable-next-line quality/no-unsafe-dictionary-type -- test doubles stand in for engine payloads, which are open-ended
  [key: string]: unknown;
}

/** The prefix of every jev-api tool name: the bundled MCP server's (equals `JEV_TOOL_PREFIX` of src/hooks/jev/tools.ts; src/hooks/pure.test.ts fails on drift of the source). */
export const TOOL_PREFIX = "mcp__plugin_jev-api_jev__";

/** jev-api's request tool, the name jevfort asks Jev through (equals `JEV_REQUEST` of src/hooks/jev/tools.ts; test/pure.test.ts fails on drift of the source). */
export const REQUEST_TOOL = TOOL_PREFIX + "request";

/**
 * The id of a request question by its instructions (the start of each question jevfort asks).
 *
 * @param instructions - The question's instructions text.
 * @returns The id, or undefined for a question this kit does not know.
 */
export function questionId(instructions: string): string | undefined {
  const starts: Array<[string, string]> = [
    ["An AI coding model works on the user request in `request` and ran its last step", "step_effort"],
    ["An AI coding assistant is working on the user request in `request`", "next_action"],
    ["Can the user request in `request` be fully answered", "single_action"],
    ["How much reasoning effort does a mid-tier AI coding model", "effort"],
    ["Is the user request in `request` a purely mechanical task", "mechanical"],
    ["An AI coding assistant just ended a turn.", "end"],
  ];

  return starts.find(([start]) => instructions.startsWith(start))?.[1];
}

interface DictTable {
  [type: string]: Dict;
}

/** What the fake answers a question the test leaves open, by type: not true, leave it to Claude, an unconfident score. */
export const NEUTRAL: DictTable = {
  noul: { type: "noul", noul: 0 },
  choice: { type: "choice", choice: "claude", probabilities: { claude: 1 }, confidence: 1 },
  score: { type: "score", score: 0, probabilities: {}, confidence: 0 },
};
