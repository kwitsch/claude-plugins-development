/**
 * Built-in CLI commands the command list can report as user commands but the Skill tool refuses (`/diff` did).
 * Failed skills are also blocklisted at run time.
 */
export const BUILTIN_COMMANDS = new Set(
  ("add-dir agents bug clear compact config context cost diff doctor exit export help hooks ide init "
    + "install-github-app login logout mcp memory model permissions plugin pr-comments release-notes resume "
    + "review rewind status statusline terminal-setup theme upgrade usage vim").split(" "),
);

/** The store key of the skills the Skill tool refused. */
export const SKILL_BLOCKLIST_KEY = "skillBlocklist";

/** MCP sign-in tools are never the next step of a coding turn. */
export const AUTH_TOOL = /__(authenticate|complete_authentication)$/;
const MAX_RELATED = 8;

const STOPWORDS = new Set(
  ("the and for with this that these those when what which where how why who any all can could would should will "
    + "you your use used using user users from into onto about over than then them they its it's are was were has have "
    + "had not but also only just some more most very like want need make made create new get set show see one two "
    + "file files read run runs tool tools skill skills command commands claude code project before after first step "
    + "please let lets now ok okay yes here there out other each every such via per our we me my is be to of in on at "
    + "an a or do does did done if so as by up no").split(" "),
);

function words(text: string) {
  const out = new Set<string>();

  for (const w of text.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (w.length < 3 || STOPWORDS.has(w) || /^\d+$/.test(w)) {
      continue;
    }

    const stem = w.replace(/(ing|ed|es|e|s)$/, "");

    out.add(stem.length >= 3 && !w.endsWith("ss") ? stem : w);
  }

  return out;
}

/**
 * Skills and tools whose name or description shares words with the prompt, best first. A name word counts double;
 * one description word alone is not enough, so generic overlaps ("document", "video") need a second word.
 *
 * @typeParam T - A named, described item.
 * @param prompt - The request.
 * @param items - The skills or tools.
 * @returns The related items, at most {@link MAX_RELATED}.
 */
export function relevant<T extends { name: string; description: string }>(prompt: string, items: ReadonlyArray<T>) {
  const want = words(prompt);

  if (!want.size) {
    return [];
  }

  const scored = items.map((item) => {
    const name = words(item.name.replace(/^mcp__/, "").replaceAll(/[_:]+/g, " "));
    const desc = words(item.description);
    let score = 0;

    for (const w of name) {
      if (want.has(w)) {
        score += 2;
      }
    }

    for (const w of desc) {
      if (want.has(w) && !name.has(w)) {
        score += 1;
      }
    }

    return { item, score };
  });

  return scored
    .filter((s) => s.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RELATED)
    .map((s) => s.item);
}

/**
 * One entry per skill: `anthropic-skills:pdf` and `pdf`, or `youtube-metadata` and
 * `youtube-plugin:youtube-metadata`, are the same skill listed twice. The unprefixed name wins.
 * A prefixed name collapses only onto a listed unprefixed one: `git-tools:review` and `docs-kit:review`
 * are different skills and both stay.
 *
 * @typeParam T - A named item.
 * @param skills - The listed skills.
 * @returns The skills without duplicates.
 */
export function dedupeSkills<T extends { name: string }>(skills: ReadonlyArray<T>) {
  const bare = new Set(skills.flatMap((s) => (s.name.includes(":") ? [] : [s.name])));

  const base = (n: string) => {
    const b = n.slice(n.lastIndexOf(":") + 1);

    return bare.has(b) ? b : n;
  };

  const byBase = new Map<string, T>();

  for (const s of skills) {
    const kept = byBase.get(base(s.name));

    if (!kept || (kept.name.includes(":") && !s.name.includes(":"))) {
      byBase.set(base(s.name), s);
    }
  }

  return skills.filter((s) => byBase.get(base(s.name)) === s);
}
