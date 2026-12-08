import type { Args } from "claude-code";

const SEG = String.raw`(^|&&|\|\||;)\s*(rtk\s+)?`;

const GRAPHMIND_CMD = new RegExp(`${SEG}graphmind\\b`, "m");

const SEARCH_CMD = new RegExp(`${SEG}(grep|egrep|rg|ag|ugrep|find|fd|bfs)\\b`, "m");

function str(v: unknown) {
  return typeof v === "string" ? v : "";
}

/**
 * Whether this tool call looks like a code search graphmind should answer (and not an exhaustive one, where grep is better).
 *
 * @param call - The tool call.
 * @returns True to nudge.
 */
export function shouldNudge(call: Args<"tool.call">) {
  const tool = String(call.tool);
  const command = call.tool === "Bash" ? str(call.command) : "";
  const description = call.tool === "Bash" || call.tool === "Agent" ? str(call.description) : "";
  const check = `${command} ${description}`;
  let search = false;

  if (tool === "Grep" || tool === "Glob") {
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
