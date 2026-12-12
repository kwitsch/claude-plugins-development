const TYPED = new Set(["composer", "sdk", "bridge", "slack-ping"]);

/** The refusal of `on` when the user did not type the command. */
export const ON_NOT_ASKED = "issues: the loop starts only when you type /github-issue-system:issues on yourself; the model may not start it.";

/**
 * Whether a submitted prompt is the user typing the `issues` command (a person's prompt, not a plugin's or an agent's).
 *
 * @param e - The `prompt.submit` event.
 * @returns True for the typed command.
 */
export function typedIssuesCommand(e: { command?: { name: string } | undefined; isMeta?: true | undefined; origin?: unknown }) {
  // WARNING: read defensively: a prompt raised without an origin (the test kit's own submits) must not fail the hook.
  const kind = typeof e.origin === "object" && e.origin !== null && "kind" in e.origin && typeof e.origin.kind === "string" ? e.origin.kind : "";

  return e.command?.name === "github-issue-system:issues" && e.isMeta !== true && TYPED.has(kind);
}
