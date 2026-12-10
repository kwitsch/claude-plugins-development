/** Copy of `SKILL_REF` in src/hooks/turn-end.ts. */
export const SKILL_REF = "resolve-questions";

/** Copy of `ESCALATE_ASK` in src/hooks/turn-end.ts. */
export const ESCALATE_ASK = `Your last answer contains an open question for the user. Run the ${SKILL_REF} skill of the decide plugin now (not taskflow:decide) to put it to the user, then continue the task with the answer.`;

/** Copy of `ESCALATE_HEADLESS` in src/hooks/turn-end.ts. */
export const ESCALATE_HEADLESS = `Your last answer contains an open question, but decide's headless mode is on: the user is not available. Run the ${SKILL_REF} skill of the decide plugin now (not taskflow:decide, which asks the user), then continue the task with its decisions until the task is done.`;

/** Copy of `ASK_DENY` in src/hooks/turn-end.ts. */
export const ASK_DENY = `decide: headless mode is on, the user is not available. Do not call AskUserQuestion and do not run taskflow:decide (it asks the user): run the ${SKILL_REF} skill of the decide plugin for these questions and continue.`;

/** Copy of `HEADLESS_ON_LINE` in src/hooks/turn-end.ts. */
export const HEADLESS_ON_LINE = `Decide every open question with the ${SKILL_REF} skill of the decide plugin (not taskflow:decide); never call AskUserQuestion until the task is done.`;

/** Copy of `TURN_DONE_NOTICE` in src/hooks/turn-end.ts. */
export const TURN_DONE_NOTICE = "Claude finished the turn: ";

/** Copy of `TASK_DONE_NOTICE` in src/hooks/turn-end.ts. */
export const TASK_DONE_NOTICE = "Headless task finished: ";

/** Copy of `OPEN_QUESTION_NOTICE` in src/hooks/turn-end.ts. */
export const OPEN_QUESTION_NOTICE = "Claude is waiting for your answer: ";

/** Copy of `HEADLESS_STUCK_NOTICE` in src/hooks/turn-end.ts. */
export const HEADLESS_STUCK_NOTICE = "Headless run stopped at an open question: ";

/** Copy of `MAX_FOLLOW_UPS` in src/hooks/turn-end.ts. */
export const MAX_FOLLOW_UPS = 50;

/** Copy of `PANE_ID` in src/hooks/inputs.ts. */
export const PANE_ID = "decide-file";

/** Copy of `PANE_MAX_BYTES` in src/hooks/inputs.ts. */
export const PANE_MAX_BYTES = 1_048_576;
