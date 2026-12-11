/**
 * Writes one debug line to stderr (Claude Code's debug log for the MCP server and a command hook) for a failure the
 * caller swallows to fail open.
 *
 * @param what - What failed.
 * @param error - The caught value.
 */
export function debugLine(what: string, error: unknown) {
  const cause = error instanceof Error ? error.message : String(error);

  process.stderr.write(`universal-lint: ${what} failed: ${cause}\n`);
}
