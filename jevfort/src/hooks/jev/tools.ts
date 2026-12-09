/** The longest error text `askJev` returns (and so the answer holds), in characters: an error body of megabytes must not be stored whole. */
export const MAX_ERROR = 1000;

/** The most options jev-api accepts in one `choice` question. */
export const MAX_CHOICE_OPTIONS = 255;

/** Prefix of the jev-api plugin's tools: its bundled MCP server `jev` (jev-api 0.8.0 or later). */
export const JEV_TOOL_PREFIX = "mcp__plugin_jev-api_jev__";
/** jev-api's `request` tool: several questions about one `state` in one request; its result is the answers in question order. */
export const JEV_REQUEST = `${JEV_TOOL_PREFIX}request` as const;
/** The jev-api tools jevfort needs, by full name. */
export const JEV_TOOLS = [JEV_REQUEST];

/**
 * The needed jev-api tools missing from a tool listing.
 *
 * @param names - Full names of the listed tools.
 * @returns The missing full names, empty when all are there.
 */
export function missingJevTools(names: ReadonlyArray<string>) {
  return JEV_TOOLS.filter((t) => !names.includes(t));
}
