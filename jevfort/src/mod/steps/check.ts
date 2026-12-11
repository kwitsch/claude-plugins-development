import type { JsonValue as Json } from "claude-code";
import { text } from "../context/context.js";
import type { Verdict } from "../engine/hooks.js";
import type { Io } from "../engine/io.js";
import { isRecord } from "../jev/answers.js";
import { JEV_REQUEST } from "../jev/tools.js";
import { inScratchpad } from "../policy.js";
import type { Session } from "../state/session.js";

const WRITE_TOOLS = new Set(["Edit", "Write", "NotebookEdit"]);

/** A `tool.check` call as the check reads it. */
type Checked = { tool: string; tool_use_id?: string; input?: unknown };

/**
 * Whether a verdict is one jevfort never loosens: a deny, an allow or an ask a rule raised.
 *
 * @param base - The verdict beneath.
 * @returns True when it stays as it is.
 */
export function settled(base: Verdict) {
  return base.decision === "deny" || base.decision === "allow" || (base.decision === "ask" && base.rule !== undefined);
}

/**
 * Approves jevfort's own jev-api request, Jev's vetted calls and writes into the session scratchpad over a mode's bare `ask`; every other verdict stays.
 *
 * @param io - The engine.
 * @param ses - The conversation state.
 * @param e - The checked call.
 * @param base - The verdict beneath.
 * @param origin - The plugin that raised the call, if any.
 * @returns The verdict.
 */
export async function checkVerdict(io: Io, ses: Session, e: Checked, base: Verdict, origin: string | undefined) {
  if (e.tool === JEV_REQUEST && origin === "jevfort" && !settled(base)) {
    return { ...base, decision: "allow", reason: "jevfort: its own jev-api request" } satisfies Verdict;
  }

  if (e.tool_use_id && ses.ownCalls.has(e.tool_use_id)) {
    if (settled(base) || e.tool === "Read") {
      return base;
    }

    return { ...base, decision: "allow", reason: "Jev pilot: vetted action from its read-only/project-script list" } satisfies Verdict;
  }

  const input: Record<string, Json> = isRecord(e.input) ? e.input : {};

  if (WRITE_TOOLS.has(e.tool) && !settled(base)) {
    ses.scratchpad ??= {
      roots: [...await io.tmpEnv(), "/tmp"].filter((r): r is string => Boolean(r)),
      sid: await io.sessionId(),
    };

    const target = e.tool === "NotebookEdit" ? input["notebook_path"] : input["file_path"];

    if (inScratchpad(text(target ?? ""), ses.scratchpad.sid, ses.scratchpad.roots)) {
      return { ...base, decision: "allow", reason: "jevfort: write inside this session's scratchpad" } satisfies Verdict;
    }
  }

  return base;
}
