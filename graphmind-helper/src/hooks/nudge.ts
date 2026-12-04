const SEG = String.raw`(^|&&|\|\||;)\s*(rtk\s+)?`;

const GRAPHMIND_CMD = new RegExp(`${SEG}graphmind\\b`, "m");

const SEARCH_CMD = new RegExp(`${SEG}(grep|egrep|rg|ag|ugrep|find|fd|bfs)\\b`, "m");

/** A tool call as the nudge rule reads it: the tool name and the input fields the engine puts on the event. */
export type SearchCall = {
  /** The full tool name. */
  tool: string;
  /** A `Bash` command. */
  command?: unknown;
  /** A `Bash` description. */
  description?: unknown;
  /** The agent type of an `Agent` call. */
  subagent_type?: unknown;
  /** The prompt of an `Agent` call. */
  prompt?: unknown;
};

function str(v: unknown) {
  return typeof v === "string" ? v : "";
}

/**
 * Whether this tool call looks like a code search graphmind should answer (and not an exhaustive one, where grep is better).
 *
 * @param call - The tool call.
 * @returns True to nudge.
 */
export function shouldNudge(call: SearchCall) {
  const command = str(call.command);
  const check = `${command} ${str(call.description)}`;
  let search = false;

  if (call.tool === "Grep" || call.tool === "Glob") {
    search = true;
  } else if (call.tool === "Bash") {
    search = !GRAPHMIND_CMD.test(command) && SEARCH_CMD.test(command);
  } else if (call.tool === "Agent") {
    search = call.subagent_type === "Explore" || /search|find|explore|locate|where is|which file/i.test(str(call.prompt));
  }

  if (!search) {
    return false;
  }

  if (/all (usages|occurrences|references|instances)|find all|list all|exhaustive/i.test(check)) {
    return false;
  }

  return !/\s-[a-zA-Z]*c|\|\s*wc\s|\|\s*sort\s|\|\s*uniq\s/.test(check);
}
