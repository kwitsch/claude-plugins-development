const TYPED = new Set(["composer", "sdk", "bridge", "slack-ping"]);

/** The refusal of `on` when the user did not type the command with the word `on`. */
export const ON_NOT_ASKED = "issues: the loop starts only when you type /github-issue-system:issues on yourself; the model may not start it.";

/**
 * Whether a submitted prompt is the user typing `/github-issue-system:issues on` (a person's prompt, not a plugin's or an
 * agent's; `status` and `off` do not count).
 *
 * @param e - The `prompt.submit` event.
 * @returns True for the typed command.
 */
export function typedIssuesCommand(e: { command?: { name: string; args?: string } | undefined; isMeta?: true | undefined; origin?: unknown }) {
  // WARNING: read defensively: a prompt raised without an origin (the test kit's own submits) must not fail the hook.
  const kind = typeof e.origin === "object" && e.origin !== null && "kind" in e.origin && typeof e.origin.kind === "string" ? e.origin.kind : "";

  return e.command?.name === "github-issue-system:issues" && (e.command.args ?? "").trim().split(/\s+/)[0]?.toLowerCase() === "on" && e.isMeta !== true && TYPED.has(kind);
}
