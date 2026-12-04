/** The nudge sent once per session when a code search could go through graphmind. */
export const NUDGE = "⚡ This project is graphmind-indexed. Use /gm <query> for code exploration (symbols, callers, deps, outlines). Grep only for string literals/config values.";

const STOPWORDS = new Set(
  ("comment how where what who why which show montre explique explain trace parcour fonctionne marche does is me moi la le les the this that these those a an de du des un une et ou en au pour avec sur dans qui que ce ca il elle nous vous ils sont est ont fait faire peut doit from to in of and or but not for with on at by all each can will would should could may might just also very too here there now then be been have has had do it its i you we they je tu ne pas plus aussi bien tout rien encore deja toujours jamais trop peu maintenant ici oui non ok go fais veux peux dois bump version commit push test build run check fix add remove update change make create delete set get put u ur pls please need want like use using see know think sure yes any some into about after before again still done let lets did was were are am our your my their them him her his she he one two other more most much many out up down off over only same than if else so because thing things way good better best new old").split(" "),
);

const NOT_TYPED = ["<task-notification", "<cross-session-message", "<command-", "<local-command", "<system-reminder"];

const CODE_PROMPT = /comment (fonctionne|marche)|how does|where is|où est|show me|montre|architecture|structure|schema|diagram|explique|explain|what does|qui appelle|who calls|trace|flow|parcour|find|cherche|search|look|refactor|implement|ajoute|^(?=(?<a>.*?add))\k<a>.*to|modify|^(?=(?<c>.*?change))\k<c>.*in|^(?=(?<f>.*?fix))\k<f>.*in|debug|implémente|créer|create/im;

/**
 * Whether a prompt is worth a recall: typed by a person and at least 10 characters.
 *
 * @param prompt - The prompt text.
 * @returns True when recall may run.
 */
export function isRecallable(prompt: string) {
  return prompt.length >= 10 && !NOT_TYPED.some((p) => prompt.startsWith(p));
}

/**
 * Whether a prompt is about code, so a symbol search is worth it.
 *
 * @param prompt - The prompt text.
 * @returns True for exploration and implementation prompts.
 */
export function isCodePrompt(prompt: string) {
  return CODE_PROMPT.test(prompt);
}

/**
 * Up to five search terms: identifiers first (camelCase, snake_case, dotted), then other words.
 *
 * @param prompt - The user's prompt.
 * @returns The terms joined by a space.
 */
export function searchTerms(prompt: string) {
  const text = prompt.replaceAll(/[A-Za-z0-9_.]{200,}/g, " ");
  const idents = (text.match(/[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9]*)+|[A-Za-z0-9]+(?:_[A-Za-z0-9]+)+|[A-Za-z][A-Za-z0-9]*[a-z0-9][A-Z][A-Za-z0-9]*/g) ?? []).map((w) => w.toLowerCase());
  const words = text.toLowerCase().replaceAll(/[^a-z0-9_]+/g, " ").split(" ").filter((w) => /^[a-z_][a-z0-9_]{2,}$/.test(w) && !STOPWORDS.has(w));

  return [...new Set([...idents, ...words])].slice(0, 5).join(" ");
}
