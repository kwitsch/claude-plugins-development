/** Copy of `SKILL_REF` in src/hooks/turn-end.ts. */
export const SKILL_REF = "resolve-questions";

/** Copy of `TASK_COMPLETE` in src/hooks/turn-end.ts. */
export const TASK_COMPLETE = "decide: task complete";

/** Copy of the private `DONE_SENTENCE` in src/hooks/turn-end.ts (pinned through the texts that hold it). */
const DONE_SENTENCE = `Only when the whole task is done, end your final answer with a one-line outcome and then the line \`${TASK_COMPLETE}\`.`;

/** Copy of `ESCALATE_ASK` in src/hooks/turn-end.ts. */
export const ESCALATE_ASK = `Your last answer leaves an open question or decision to the user. Run the ${SKILL_REF} skill of the decide plugin now (not taskflow:decide) to put it to the user, then continue the task with the answer.`;

/** Copy of `ESCALATE_HEADLESS` in src/hooks/turn-end.ts. */
export const ESCALATE_HEADLESS = `Your last answer leaves an open question or decision, but decide's headless mode is on: the user is not available. Run the ${SKILL_REF} skill of the decide plugin now (not taskflow:decide, which asks the user), then continue the task with its decisions until the task is done. ${DONE_SENTENCE}`;

/** Copy of `VERIFY_HEADLESS` in src/hooks/turn-end.ts. */
export const VERIFY_HEADLESS = `decide's headless mode is on and your last answer does not end with the line \`${TASK_COMPLETE}\`, so the task does not count as done. The user is not available: never hand a stop, a decision or a choice back. If the whole task is done, print a one-line outcome and then that line. Otherwise (you stopped early, a step failed or is blocked, you listed options for the user, or you are waiting for the user or for a background task): run the ${SKILL_REF} skill of the decide plugin now (not taskflow:decide, which asks the user) to decide what is open, investigate with tests or sub-agents where evidence is missing, wait for background tasks inside the turn, continue until the task is done, and then print that line. Only a permission refusal or a missing access that just the user can grant is no decision: when nothing else is left, repeat your last answer word for word, which ends the run with a notice to the user.`;

/** Copy of `ASK_DENY` in src/hooks/turn-end.ts. */
export const ASK_DENY = `decide: headless mode is on, the user is not available. Do not call AskUserQuestion and do not run taskflow:decide (it asks the user): run the ${SKILL_REF} skill of the decide plugin for these questions and continue. ${DONE_SENTENCE}`;

/** Copy of `HEADLESS_ON_LINE` in src/hooks/turn-end.ts. */
export const HEADLESS_ON_LINE = `Decide every open question with the ${SKILL_REF} skill of the decide plugin (not taskflow:decide); never call AskUserQuestion until the task is done. ${DONE_SENTENCE}`;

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

/** Copy of `SKILLS_SERVER` in src/hooks/skill-mode.ts. */
export const SKILLS_SERVER = "decide-skills";

/** Copy of `MODE_TOOL` in src/hooks/skill-mode.ts. */
export const MODE_TOOL = "skill_mode";

/** Copy of `QUESTION_SKILL` in src/hooks/skill-mode.ts. */
export const QUESTION_SKILL = "resolve-questions";

/** Copy of `VARIANT_SKILL` in src/hooks/skill-mode.ts. */
export const VARIANT_SKILL = { interactive: "resolve-questions-interactive", headless: "resolve-questions-headless" };

/** Copy of `PANE_ID` in src/hooks/inputs.ts. */
export const PANE_ID = "decide-file";

/** Copy of `PANE_MAX_BYTES` in src/hooks/inputs.ts. */
export const PANE_MAX_BYTES = 1_048_576;
