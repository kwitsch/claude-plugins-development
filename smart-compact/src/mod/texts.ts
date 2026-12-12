/** The tool's answer: the model should end its turn now. */
export const QUEUED_TEXT = "smart-compact: compaction queued. End your turn now with one short line; the conversation is compacted once the turn ends and then continues.";

/** The prompt sent after a requested compaction. */
export const CONTINUE_AFTER_COMPACT = "smart-compact: the conversation was compacted as requested. Continue with the task where you left off.";

/** The warning toast while the built-in auto-compact is on. */
export const AUTO_COMPACT_WARNING = "smart-compact: built-in auto-compact is on and can compact at a bad moment. Turn it off in /config.";
