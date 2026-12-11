/**
 * The message of a caught value.
 *
 * @param error - What was thrown.
 * @returns Its message, or its text.
 */
export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
