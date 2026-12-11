const ANSWERS_HEAD = "The user answered the open points of your last answer:";

const ANSWERS_TAIL = "Continue the task with these answers.";

const DECISIONS_HEAD = "decide's headless mode is on and the user is not available. The open points of your last answer were decided for the user:";

const DECISIONS_TAIL = "Continue the task with these decisions until the whole task is done. Do not hand a decision, a stop or a choice back to the user.";

const lines = (rows: ReadonlyArray<{ question: string; answer: string; by?: string }>) => rows.map((r) => `- ${r.question}\n  -> ${r.answer}${r.by === undefined ? "" : ` (decided by ${r.by})`}`).join("\n");

/**
 * The prompt with the user's answers.
 *
 * @param rows - One row per answered question.
 * @returns The prompt text.
 */
export const answersPrompt = (rows: ReadonlyArray<{ question: string; answer: string }>) => `${ANSWERS_HEAD}\n\n${lines(rows)}\n\n${ANSWERS_TAIL}`;

/**
 * The prompt with headless mode's decisions.
 *
 * @param rows - One row per decided question, naming who decided.
 * @returns The prompt text.
 */
export const decisionsPrompt = (rows: ReadonlyArray<{ question: string; answer: string; by: string }>) => `${DECISIONS_HEAD}\n\n${lines(rows)}\n\n${DECISIONS_TAIL}`;

/**
 * The prompt that sends a headless run on after an early stop, a block or an open point no tier could decide.
 */
export const CONTINUE_PROMPT = "decide's headless mode is on and the user is not available. Your last answer ended before the whole task was done. Do not hand it back: decide what is open yourself with the option that best fits the task (the safe, reversible one where a risk is named), investigate with tests or sub-agents where evidence is missing, and continue until the whole task is done. Only when what stops you is a permission refusal or an access that just the user can grant, repeat your last answer word for word, which ends the run with a notice to the user.";
