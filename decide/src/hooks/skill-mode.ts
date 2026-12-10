// oxlint-disable landmines/max-exports-per-module -- the mode contract between the mod and the MCP server: the mode words, the server and tool names and the skill variant map, imported by both and by the tests
/**
 * The session's effective mode as decide's MCP server knows it: which variant of the question skill it serves.
 * `headless` is `isHeadless` true (`claude -p`, or the stored flag), `interactive` everything else.
 */
export type SkillMode = "interactive" | "headless";

/** Every mode word, in the order the setter tool's schema lists them. */
export const SKILL_MODES: ReadonlyArray<SkillMode> = ["interactive", "headless"];

/** The key of decide's MCP server in `mcp.template.json`: `$.mcp.connect` takes it. */
export const SKILLS_SERVER = "decide-skills";

/**
 * The server's one tool: the mod reports the effective mode through it (`$.mcp.call`), and the server serves that
 * mode's variant of the question skill. Model-visible by rule (a tool a mod reaches through `$.mcp.call` must be),
 * harmless: it changes only which variant the server serves until the mod's next report.
 */
export const MODE_TOOL = "skill_mode";

const PLUGIN = "decide";

/** The question skill's entry point, a stub (listed, typed as `/decide:resolve-questions`). */
export const QUESTION_SKILL = "resolve-questions";

/** The plugin skill (and the source file the server serves) of each mode's procedure. */
export const VARIANT_SKILL: Readonly<Record<SkillMode, string>> = {
  interactive: "resolve-questions-interactive",
  headless: "resolve-questions-headless",
};

const ROUTED = new Set([QUESTION_SKILL, VARIANT_SKILL.interactive, VARIANT_SKILL.headless].flatMap((name) => [name, `${PLUGIN}:${name}`]));

/**
 * Whether a `Skill` call names decide's question skill (the stub or a variant, with or without the `decide:` prefix).
 *
 * @param skill - The `skill` input of the call.
 * @returns True for a name `routeSkill` routes.
 */
export function isQuestionSkill(skill: unknown) {
  return typeof skill === "string" && ROUTED.has(skill);
}

/**
 * The mode of `isHeadless`.
 *
 * @param headless - Whether headless mode is effectively on.
 * @returns The mode word.
 */
export function modeOf(headless: boolean) {
  return (headless ? "headless" : "interactive") satisfies SkillMode;
}

/**
 * The skill a `Skill` tool call of decide's question skill runs: every name of it (the stub and both variants, with
 * or without the `decide:` prefix) goes to the current mode's variant. Any other skill, the MCP-served
 * `decide-skills:resolve-questions` included, is left alone.
 *
 * @param skill - The `skill` input of the call.
 * @param mode - The session's effective mode, read at the call.
 * @returns The plugin skill to run instead, or undefined to leave the call as it is.
 */
export function routeSkill(skill: unknown, mode: SkillMode) {
  if (!isQuestionSkill(skill)) {
    return undefined;
  }

  const target = `${PLUGIN}:${VARIANT_SKILL[mode]}`;

  return skill === target ? undefined : target;
}
