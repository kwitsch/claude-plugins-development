#!/usr/bin/env node

const REASON = "Interaction rule violation: the final response closes with a question mark. "
  + "A question to the user goes through the AskUserQuestion tool; a question you answer yourself becomes a heading line "
  + "ending in a colon plus a bullet list (the CRITICAL RULE from the session start, Output format). Redo the answer, no exceptions.";

type StopInput = {
  stop_hook_active?: boolean;
  agent_id?: string;
  last_assistant_message?: string;
};

const endsInQuestion = (answer: string) => {
  const text = answer
    .replaceAll(/```[\s\S]*?```/g, "")
    .replaceAll(/`[^`\n]*`/g, "")
    .split("\n")
    .filter((l) => !l.trimStart().startsWith(">"))
    .join("\n")
    .trim();

  const last = text.split(/\n\s*\n/).pop() ?? "";

  return /\?(\s|$)/.test(last);
};

let raw = "";

process.stdin.setEncoding("utf8");

process.stdin.on("data", (chunk: string) => {
  raw += chunk;
});

process.stdin.on("end", () => {
  let input: StopInput = {};

  try {
    const parsed: unknown = JSON.parse(raw);

    if (typeof parsed === "object" && parsed !== null) {
      input = {
        stop_hook_active: "stop_hook_active" in parsed && typeof parsed.stop_hook_active === "boolean" ? parsed.stop_hook_active : undefined,
        agent_id: "agent_id" in parsed && typeof parsed.agent_id === "string" ? parsed.agent_id : undefined,
        last_assistant_message: "last_assistant_message" in parsed && typeof parsed.last_assistant_message === "string" ? parsed.last_assistant_message : undefined,
      };
    }
  } catch {
  }

  if (input.stop_hook_active === true || input.agent_id !== undefined || typeof input.last_assistant_message !== "string") {
    return;
  }

  if (endsInQuestion(input.last_assistant_message)) {
    process.stdout.write(JSON.stringify({ decision: "block", reason: REASON }));
  }
});
