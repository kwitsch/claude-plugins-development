/** Copy of `TURN_DONE_NOTICE` in src/hooks/turn-end.ts. */
export const TURN_DONE_NOTICE = "Claude finished the turn: ";

/** Copy of `STOPPED_NOTICE` in src/hooks/turn-end.ts. */
export const STOPPED_NOTICE = "Claude stopped before the task was done: ";

/** Copy of `TASK_DONE_NOTICE` in src/hooks/turn-end.ts. */
export const TASK_DONE_NOTICE = "Headless task finished: ";

/** Copy of `UNCONFIRMED_NOTICE` in src/hooks/turn-end.ts. */
export const UNCONFIRMED_NOTICE = "Headless run ended, not confirmed done: ";

/** Copy of `OPEN_QUESTION_NOTICE` in src/hooks/turn-end.ts. */
export const OPEN_QUESTION_NOTICE = "Claude is waiting for your answer: ";

/** Copy of `HEADLESS_STUCK_NOTICE` in src/hooks/turn-end.ts. */
export const HEADLESS_STUCK_NOTICE = "Headless run stopped at an open question: ";

/** Copy of `ASK_DENY` in src/hooks/turn-end.ts. */
export const ASK_DENY = "decide: headless mode is on, the user is not available. Do not call AskUserQuestion and do not run taskflow:decide (it asks the user). Write the open questions with their options into your final answer and end the turn: decide decides them and sends the decisions back.";

/** Copy of `HEADLESS_ON_LINE` in src/hooks/turn-end.ts. */
export const HEADLESS_ON_LINE = "At every turn end decide judges your final answer: open questions are decided for the user and sent back, an early stop gets a prompt to continue, and the user is notified once the task is done. Never call AskUserQuestion; end the turn with the open questions in your final answer instead.";

/** Copy of `MAX_FOLLOW_UPS` in src/hooks/turn-end.ts. */
export const MAX_FOLLOW_UPS = 50;

/** Copy of `CONTINUE_PROMPT` in src/hooks/questions.ts. */
export const CONTINUE_PROMPT = "decide's headless mode is on and the user is not available. Your last answer ended before the whole task was done. Do not hand it back: decide what is open yourself with the option that best fits the task (the safe, reversible one where a risk is named), investigate with tests or sub-agents where evidence is missing, and continue until the whole task is done. Only when what stops you is a permission refusal or an access that just the user can grant, repeat your last answer word for word, which ends the run with a notice to the user.";

/** Copy of `ANSWERS_HEAD` in src/hooks/questions.ts. */
export const ANSWERS_HEAD = "The user answered the open points of your last answer:";

/** Copy of `ANSWERS_TAIL` in src/hooks/questions.ts. */
export const ANSWERS_TAIL = "Continue the task with these answers.";

/** Copy of `DECISIONS_HEAD` in src/hooks/questions.ts. */
export const DECISIONS_HEAD = "decide's headless mode is on and the user is not available. The open points of your last answer were decided for the user:";

/** Copy of `DECISIONS_TAIL` in src/hooks/questions.ts. */
export const DECISIONS_TAIL = "Continue the task with these decisions until the whole task is done. Do not hand a decision, a stop or a choice back to the user.";

/** Copy of `HEADER` in src/hooks/questions.ts. */
export const HEADER = "Decision";

/** Copy of `JEV_TOOL` in src/hooks/verdict.ts. */
export const JEV_TOOL = "mcp__plugin_jev-api_jev__request";

/** Copy of `JEV_TIMEOUT_S` in src/hooks/verdict.ts. */
export const JEV_TIMEOUT_S = 8;

/** Copy of `EXTRACT_MODEL` in src/hooks/turn-flow.ts. */
export const EXTRACT_MODEL = "haiku";

/** Copy of `PANE_ID` in src/hooks/inputs.ts. */
export const PANE_ID = "decide-file";
