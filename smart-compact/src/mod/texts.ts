/** The tool's answer: the model should end its turn now. */
export const QUEUED_TEXT = "smart-compact: compaction queued. End your turn now with one short line; the conversation is compacted once the turn ends and then continues.";

/** The prompt sent after a requested compaction and after a stop at the hard limit. */
export const CONTINUE_AFTER_COMPACT = "smart-compact: the requested compaction is over. Continue with the task where you left off.";

/** The answer that takes the place of a model request once the hard limit is reached during a turn. */
export const HARD_STOP_TEXT = "smart-compact: the context is almost full. The conversation is compacted now and then continues.";

/** The fallback toast when the built-in auto-compact could not be switched off. */
export const AUTO_COMPACT_WARNING = "smart-compact: built-in auto-compact is on and could not be switched off. It can compact at a bad moment: turn it off in /config.";
