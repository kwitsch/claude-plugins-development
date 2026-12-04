// Structural checks of the built taskflow plugin: manifest, the seven skills, the six workflow scripts, the twelve
// agents, the docs, plus the developer notes (taskflow/CLAUDE.md, taskflow/.claude/rules/) and oxlint.config.ts from
// their source paths. Ported from the old bats suite; grep line matches become `m`-flag regexes over the whole text,
// `[[:space:]]` becomes `[ \t]`. Shipped files are read from the built plugin/, so build before testing.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vitest";

/** The repository root. */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
/** The built plugin, relative to the root. */
const PLUGIN = "taskflow/plugin";
/** The build-task skill. */
const SKILL = `${PLUGIN}/skills/build-task`;
/** The dispatch-task skill. */
const DISPATCH = `${PLUGIN}/skills/dispatch-task`;
/** The review-task skill. */
const REVIEW_TASK = `${PLUGIN}/skills/review-task`;
/** The spec-task skill. */
const SPEC_TASK = `${PLUGIN}/skills/spec-task`;
/** The plan-task skill. */
const PLAN_TASK = `${PLUGIN}/skills/plan-task`;
/** The spec script's usage doc, owned by spec-task. */
const SPEC_REF = `${SPEC_TASK}/workflows/spec.md`;
/** The plan script's usage doc, owned by plan-task. */
const PLAN_REF = `${PLAN_TASK}/workflows/plan.md`;
/** The design-task skill. */
const DESIGN_TASK = `${PLUGIN}/skills/design-task`;
/** The design script's usage doc, owned by design-task. */
const DESIGN_REF = `${DESIGN_TASK}/workflows/design.md`;
/** build-task's two usage docs. */
const BT_WF = `${SKILL}/workflows`;
/** The agent files. */
const AGENTS = `${PLUGIN}/agents`;
/** The workflow scripts. */
const WORKFLOWS = `${PLUGIN}/workflows`;
/** The plugin's developer notes (formerly plugins/taskflow/CLAUDE.md). */
const DEV_NOTES = "taskflow/CLAUDE.md";
/** The workflow rule (formerly workflows/CLAUDE.md). */
const WF_RULE = "taskflow/.claude/rules/workflows.md";
/** The dispatch-task rule (formerly skills/dispatch-task/CLAUDE.md). */
const DISPATCH_RULE = "taskflow/.claude/rules/dispatch-task.md";
/** Everything the old suite swept as "the plugin": the shipped files and the developer notes. */
const TREE = [PLUGIN, DEV_NOTES, "taskflow/.claude/rules"];
/** The NO_NARRATION constant every build-task script defines. */
const NO_NARRATION_CONST = "const NO_NARRATION = \"No narrative text between tool calls — call tools silently and speak only in your final message (the report or structured output). Write that final message in English, whatever the language of the task or its inputs; commit messages are not covered.\";";
/** German stopwords that must not appear in workflow comments. */
const GERMAN = /\b(und|oder|nicht|wird|werden|auch|sowie|sind|eine|einen|kein|keine|wenn|dass|immer|nie|schritt)\b/i;
/** The five build-task script names. */
const BT_NAMES = ["design", "spec", "plan", "implement", "ship"];
/** build-task's two usage docs, relative to the build-task skill (design.md, spec.md and plan.md live in design-task, spec-task and plan-task). */
const USAGE_DOCS = ["implement", "ship"].map((n) => `workflows/${n}.md`);

/**
 * Absolute path of a repository path.
 *
 * @param rel - Path relative to the repository root.
 * @returns The absolute path.
 */
const abs = (rel: string): string => join(ROOT, rel);

/**
 * Reads a repository file.
 *
 * @param rel - Path relative to the repository root.
 * @returns The file text.
 */
const read = (rel: string): string => readFileSync(abs(rel), "utf8");

/**
 * Whether a file contains a literal string (grep -F).
 *
 * @param rel - Path relative to the repository root.
 * @param s - The literal.
 * @returns True on a match.
 */
const has = (rel: string, s: string): boolean => read(rel).includes(s);

/**
 * Whether a file exists and is not empty (test -s).
 *
 * @param rel - Path relative to the repository root.
 * @returns True when it has content.
 */
const nonEmpty = (rel: string): boolean => existsSync(abs(rel)) && statSync(abs(rel)).size > 0;

/**
 * Number of lines of a file that contain a literal (grep -c).
 *
 * @param rel - Path relative to the repository root.
 * @param s - The literal.
 * @returns The line count.
 */
const countLines = (rel: string, s: string): number => read(rel).split("\n").filter((l) => l.includes(s)).length;

/**
 * File names of a directory with a suffix, sorted.
 *
 * @param rel - Directory relative to the repository root.
 * @param suffix - File name suffix.
 * @returns The names.
 */
const ls = (rel: string, suffix: string): string[] => readdirSync(abs(rel)).filter((f) => f.endsWith(suffix)).sort();

/**
 * Every file below the given paths (files are returned as is).
 *
 * @param rels - Files or directories relative to the repository root.
 * @returns Repository-relative file paths.
 */
function files(rels: string[]): string[] {
  return rels.flatMap((rel) => (statSync(abs(rel)).isDirectory() ? files(readdirSync(abs(rel)).map((n) => `${rel}/${n}`)) : [rel]));
}

/**
 * Files below the given paths that match (grep -r).
 *
 * @param rels - Files or directories relative to the repository root.
 * @param re - The pattern, matched per line.
 * @returns The matching files.
 */
const sweep = (rels: string[], re: RegExp): string[] => files(rels).filter((f) => read(f).split("\n").some((l) => re.test(l)));

/**
 * Escapes a literal for use in a RegExp.
 *
 * @param s - The literal.
 * @returns The escaped pattern.
 */
const lit = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether a line containing `head` contains `next` itself or on the line after it (grep -A1 -F head | grep -F next).
 * dprint puts a multi-line arrow body or a `+` continuation on the line after its head.
 *
 * @param head - Literal of the first line.
 * @param next - Literal expected right after it.
 * @param rel - Path relative to the repository root.
 * @returns True on a match.
 */
function followedBy(head: string, next: string, rel: string): boolean {
  const lines = read(rel).split("\n");
  return lines.some((l, i) => l.includes(head) && (l.includes(next) || (lines[i + 1] ?? "").includes(next)));
}

/** The AsyncFunction constructor: its body parser is the Workflow runtime's implicit async wrapper. */
const AsyncFunction = Object.getPrototypeOf(async function() {}).constructor as new(body: string) => unknown;

/**
 * Parses a workflow script as an async function body; throws a SyntaxError when it does not parse.
 *
 * @param src - The script text.
 */
function parsesAsAsyncBody(src: string): void {
  new AsyncFunction(src.replace(/^export /m, ""));
}

/**
 * The lines of a section of a markdown file: after the heading line, up to the next `## ` heading.
 *
 * @param rel - Path relative to the repository root.
 * @param heading - The exact heading line.
 * @returns The section text (empty when the heading is missing).
 */
function section(rel: string, heading: string): string {
  const lines = read(rel).split("\n");
  const start = lines.indexOf(heading);
  if (start < 0) return "";
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

/**
 * Asserts that a file contains every literal.
 *
 * @param rel - Path relative to the repository root.
 * @param literals - The literals.
 */
function expectHas(rel: string, literals: string[]): void {
  for (const s of literals) expect(has(rel, s), `${rel} should contain ${s}`).toBe(true);
}

/**
 * Asserts that a file contains none of the literals.
 *
 * @param rel - Path relative to the repository root.
 * @param literals - The literals.
 */
function expectLacks(rel: string, literals: string[]): void {
  for (const s of literals) expect(has(rel, s), `${rel} should not contain ${s}`).toBe(false);
}

/**
 * Asserts that no comment text of a workflow script is German (diacritics anywhere, stopwords in `//` comments).
 *
 * @param rel - Path relative to the repository root.
 */
function expectEnglishComments(rel: string): void {
  const text = read(rel);
  expect(text).not.toMatch(/[äöüßÄÖÜ]/);
  const comments = text.split("\n").map((l) => /\/\/.*/.exec(l)?.[0]).filter((c): c is string => c !== undefined);
  expect(comments.filter((c) => GERMAN.test(c))).toEqual([]);
}

describe("manifest", () => {
  const manifest = JSON.parse(read(`${PLUGIN}/.claude-plugin/plugin.json`));
  const pkg = JSON.parse(read("taskflow/package.json"));

  test("plugin.json is valid and has required fields, no userConfig (deliberate — see CLAUDE.md)", () => {
    expect(manifest.name).toBe("taskflow");
    expect(typeof manifest.version).toBe("string");
    expect(manifest.description.length).toBeGreaterThan(0);
    expect(manifest).not.toHaveProperty("userConfig");
  });

  test("package.json and plugin.json versions agree and are 3.7.1", () => {
    expect(pkg.version).toBe("3.7.1");
    expect(manifest.version).toBe(pkg.version);
  });

  test("plugin.json is generated from package.json: claudePlugin is {}, same description, no userConfig", () => {
    expect(pkg.claudePlugin).toEqual({});
    expect(manifest.description).toBe(pkg.description);
    expect(manifest.author).toEqual({ name: "Kwitsch" });
    expect(manifest).not.toHaveProperty("userConfig");
    expect(manifest.description).toBe("Runs a spec-driven design and delivery pipeline for a task (/taskflow:build-task) and reviews and fixes a branch's changes (/taskflow:review-task).");
  });

  test("no design-to-spec mention survives in the plugin or its developer notes", () => {
    expect(sweep(TREE, /design-to-spec/)).toEqual([]);
  });
});

describe("build output", () => {
  test("plugin/bin/ship-ensure-mergeable.mjs exists, is executable and starts with the node shebang", () => {
    const f = `${PLUGIN}/bin/ship-ensure-mergeable.mjs`;
    expect(existsSync(abs(f))).toBe(true);
    expect(statSync(abs(f)).mode & 0o111).not.toBe(0);
    expect(read(f).split("\n")[0]).toBe("#!/usr/bin/env node");
  });

  test("plugin/bin/ship-pr.mjs exists, is executable, starts with the node shebang and imports only node: builtins", () => {
    const f = `${PLUGIN}/bin/ship-pr.mjs`;
    expect(existsSync(abs(f))).toBe(true);
    expect(statSync(abs(f)).mode & 0o111).not.toBe(0);
    expect(read(f).split("\n")[0]).toBe("#!/usr/bin/env node");
    expect(read(f)).not.toMatch(/from\s*["'](?!node:)/);
  });

  test("the repository layout check accepts plugin/", () => {
    const r = spawnSync(process.execPath, ["development/scripts/check-plugin-layout.ts", "taskflow"], { cwd: ROOT, encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  test("no CLAUDE.md is shipped in plugin/", () => {
    expect(files([PLUGIN]).filter((f) => f.endsWith("/CLAUDE.md"))).toEqual([]);
  });
});

describe("build-task skill", () => {
  const F = `${SKILL}/SKILL.md`;

  test("build-task SKILL.md exists", () => {
    expect(existsSync(abs(F))).toBe(true);
  });

  test("build-task SKILL.md has name and description frontmatter", () => {
    expect(read(F)).toMatch(/^name:[ \t]*build-task/m);
    expect(read(F)).toMatch(/^description:/m);
  });

  test("build-task SKILL.md allowed-tools includes Workflow and AskUserQuestion", () => {
    expect(read(F)).toMatch(/^allowed-tools:.*Workflow/m);
    expect(read(F)).toMatch(/^allowed-tools:.*AskUserQuestion/m);
  });

  test("build-task SKILL.md is model-invocable (no disable-model-invocation)", () => {
    expect(read(F)).not.toMatch(/^disable-model-invocation:[ \t]*true/m);
  });

  test("build-task SKILL.md references its two usage reference files", () => {
    expectHas(F, USAGE_DOCS);
  });

  test("both build-task usage reference files exist and are non-empty; the references/ directory is gone", () => {
    for (const f of USAGE_DOCS) expect(nonEmpty(`${SKILL}/${f}`), f).toBe(true);
    expect(existsSync(abs(`${SKILL}/references`))).toBe(false);
  });

  test("build-task SKILL.md runs implement and ship by name, design, spec and plan through their skills, and reviews with review-task", () => {
    expectHas(F, ["Never use `scriptPath`", "taskflow:build-task-<name>", "build-task-design", "build-task-spec", "args global is undefined", "select:mcp__taskflow__get-environment", "The skill never Reads these files", "EXPLORE_PATH", "SIZE", "build-task-plan", "build-task-implement", "build-task-ship", "IMPLEMENT_PATH", "REVIEW_PATH", "PR_BODY_PATH", "implement-<slug>.json", "review-<slug>.json", "pr-body-<slug>.md", "Review level: <level> (size <X>)", "taskflow:review-task", "--size=<SIZE>", "except `REVIEW_PATH`, which the skill writes itself in step 4.3", "taskflow:spec-task", "taskflow:plan-task", "build-task-plan`", "taskflow:design-task", "[design-task](../design-task/SKILL.md)"]);
    expect(read(F)).toMatch(/^allowed-tools:.*"Skill"/m);
    expectLacks(F, ["design-to-spec", "difficulty", "spec-driven-delivery", "SHIP: false", "invoke by name", "build-task-review", "escalatedToUser", "ponytailReview", "workflows/review.md", "build-task-explore", "mcp__taskflow__size-task", "Size: <result>", "RESUME", "USER_INPUT", "user_input_required", "workflows/explore.md", "workflows/design.md"]);
    expect((read(F).match(/\n/g) ?? []).length).toBeLessThan(500);
    expect(countLines(F, "taskflow:design-task")).toBeGreaterThanOrEqual(1);
  });

  test("build-task SKILL.md runs design-task as step 2 and the spec as step 3; Deliver is step 4, the report step 5", () => {
    expectHas(F, ["(Design → Spec → Plan → Implement → Review → Ship)", "Skill(skill: \"taskflow:design-task\", args: \"<task text>\")", "A last line starting `design-task:`", "3. **Spec.** Runs once, after design-task handed over its values.", "A sub-skill's return is never the end of the turn.", "4. **Deliver.**", "5. **Report.**", "as `PLUGIN_ROOT` (step 4.4)", "create-or-update, step 4)", "scripts (step 4) fail loud", "for the step 4 calls", "step 5 then reports", "(step 5): the spec shipped without", "`SIZE` picks the designer model, the planner model and the review level."]);
    expectLacks(F, ["step 2.5", "3. **Intent confirmation.**", "5. **Spec.**", "4. **Spec.**", "5. **Deliver.**", "6. **Report.**", "(step 5.4)", "5. **Escalations & report.**", "does the spec count as", "6. **Escalations & report.**"]);
    expectHas(F, ["Skill(skill: \"taskflow:spec-task\", args: \"--size=<SIZE> <DRAFT_PATH>\")", "A last line starting `spec-task:`", "[spec-task](../spec-task/SKILL.md)", "[plan-task](../plan-task/SKILL.md)"]);
    expectLacks(F, ["{DRAFT_PATH, SPEC_PATH}", "workflows/spec.md", "workflows/plan.md"]);
    expectHas(SPEC_REF, ["spec-task runs this script; build-task calls spec-task once, after design-task returned the approved design (build-task SKILL.md step 3); intent corrections go to the designer inside design-task."]);
    expectLacks(SPEC_REF, ["re-runs the design script and then", "build-task SKILL.md step 4"]);
    expectHas(`${SPEC_TASK}/SKILL.md`, ["build-task calls it as\nits step 3."]);
    expectHas(`${PLAN_TASK}/SKILL.md`, ["its step 4.1."]);
    expectHas(`${REVIEW_TASK}/SKILL.md`, ["(step 4.3)"]);
    expect(existsSync(abs(`${BT_WF}/review.md`))).toBe(false);
  });

  test("design-pipeline usage references exist and document their contracts; build-task's explore.md and design.md are gone", () => {
    for (const f of [DESIGN_REF, SPEC_REF]) {
      expect(nonEmpty(f), f).toBe(true);
      expectHas(f, ["taskflow:build-task-", "args global is undefined", "const args = { … }", "stage: 'args'"]);
      expectLacks(f, ["claude-opus-4-8", "design-to-spec"]);
    }
    expect(existsSync(abs(`${BT_WF}/explore.md`))).toBe(false);
    expect(existsSync(abs(`${BT_WF}/design.md`))).toBe(false);
    expectHas(SPEC_REF, ["`DRAFT_PATH`", "`SPEC_PATH`", "`specPath`", "`specReviewed`", "`minorFindings`", "`USER_INPUT`", "`user_input_required`", "`conflict`", "`rounds_exhausted`"]);
    expectLacks(SPEC_REF, ["still blocking after one", "blocking findings survived the fix round"]);
  });

  test("build-task routes every decision through taskflow:decide and forwards --headless", () => {
    expect(read(F)).toMatch(/^argument-hint: "\[--skip-branch-check\] \[--headless\] \[task-description\]"$/m);
    expect(read(F)).toMatch(/^allowed-tools:.*"Agent"/m);
    expectHas(F, ["Skill(skill: \"taskflow:decide\", args: \"[--headless] <JSON>\")", "`DECISIONS:`", "never call `AskUserQuestion` directly", "`$ARGUMENTS` may start with `--skip-branch-check` and/or `--headless`", "with `--headless` prepended to `args`", "`Decided ...`"]);
    expectLacks(F, ["User decisions go through `AskUserQuestion`", "separate, mandatory", "\"id\": \"intent\"", "\"id\": \"changes\"", "(step 3's Keypoints are shown by its decide call)", "headless design did not converge after 3 resumes", "reversal-"]);
    // AskUserQuestion survives only in allowed-tools, the description and the never-call sentence
    for (const l of read(F).split("\n").filter((x) => x.includes("AskUserQuestion"))) expect(l).toMatch(/^allowed-tools:|decide skill \(AskUserQuestion|never call `AskUserQuestion` directly/);
  });

  test("build-task takes the task text from $ARGUMENTS, not a named argument", () => {
    const fm = /^---\r?\n[\s\S]*?\r?\n---/.exec(read(F))?.[0] ?? "";
    expect(fm.length).toBeGreaterThan(0);
    expect(fm).not.toMatch(/^arguments:/m);
    expect(read(F)).not.toContain("$task_description");
    expect(read(F).split("$ARGUMENTS")).toHaveLength(2); // exactly one occurrence
  });

  test("build-task SKILL.md and scripts drop the stale citations; step 5 suggests /steward only for GitHub", () => {
    expectHas(`${SKILL}/SKILL.md`, ["/steward", "when the ship return's `platform` is `github`", "Without `--headless` and without `--skip-branch-check`"]);
    expectLacks(`${SKILL}/SKILL.md`, ["script-authoring", "Fixed 2026-08-22"]);
    for (const n of ["design", "plan", "implement", "ship"]) expectLacks(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["script-authoring", "Fixed 2026-08-22"]);
  });
});

describe("workflows/", () => {
  test("every workflow script declares export const meta; spec-driven-delivery is gone", () => {
    for (const n of ls(WORKFLOWS, ".workflow.js")) expectHas(`${WORKFLOWS}/${n}`, ["export const meta = {"]);
    expect(existsSync(abs(`${WORKFLOWS}/spec-driven-delivery.workflow.js`))).toBe(false);
  });

  test("every agentType referenced by the workflows has a matching agents/*.md file", () => {
    for (const f of ls(WORKFLOWS, ".workflow.js").map((n) => `${WORKFLOWS}/${n}`)) {
      const names = new Set([...read(f).matchAll(/taskflow:([a-z-]+)/g)].map((m) => m[1]));
      for (const n of names) expect(existsSync(abs(`${AGENTS}/${n}.md`)), n).toBe(true);
    }
  });
});

describe("build-task scripts", () => {
  test("build-task design-pipeline scripts parse as async function bodies", () => {
    for (const f of ls(WORKFLOWS, ".workflow.js").filter((n) => n.startsWith("build-task-"))) {
      expect(() => parsesAsAsyncBody(read(`${WORKFLOWS}/${f}`)), f).not.toThrow();
    }
  });

  test("design.workflow.js: meta, five phases, args guards, NO_NARRATION on every inline prompt, graphmind path, lens-checked scribe, size agent, SIZE-keyed designer, blocked exits", () => {
    const F = `${WORKFLOWS}/build-task-design.workflow.js`;
    expect(nonEmpty(F)).toBe(true);
    expectHas(F, ["export const meta = {", "name: \"build-task-design\"", "function decodeArgs", "decodeArgs([\"TASK\", \"EXPLORE_PATH\", \"DRAFT_PATH\"], { GRAPHMIND_AVAILABLE: false, REPO_PATH: \"\" })", NO_NARRATION_CONST, "scoutPrompt = `${NO_NARRATION}", "`${NO_NARRATION}\\n\\nYou are a read-only codebase explorer", "seenProposedNames", "explorer: \"haiku\"", "scribe: \"haiku\"", "size: \"haiku\"", "required: [\"subsystems\"]", "mcp__graphmind__gm_search", "mcp__graphmind__gm_memory_search", "project: \"${REPO}\"", "GRAPHMIND_AVAILABLE=true requires a non-empty absolute REPO_PATH", "must be an absolute path", "{ title: \"Scout\"", "{ title: \"Explore\"", "{ title: \"Scribe\"", "{ title: \"Size\"", "{ title: \"Design\"", "phase(\"Scout\")", "phase(\"Explore\")", "phase(\"Scribe\")", "phase(\"Size\")", "phase(\"Design\")", "label: s.name", "label: \"graphmind memory\"", "## Lens: ", "_End of lens: ", "lensHeaders", "lensFooters", "agentType: \"taskflow:explore-scribe\"", "stage: \"Scout\"", "stage: \"Explore\"", "stage: \"Scribe\"", "<<<BEGIN>>>", "label: \"scribe:retry\"", "scribe could not write EXPLORE_PATH", "explorePath: EXPLORE_PATH", "select:mcp__taskflow__size-task", "label: \"size\"", "label: \"size:retry\"", "size: { enum: [\"S\", \"M\", \"L\", \"XL\"] }", "M (size agent returned no result; default)", "own reasoning", "status: \"blocked\"", "\"Re-run explore\"", "\"Retry the design\"", "\"Run another design round\"", "id: \"explore\"", "id: \"design-blocked\"", "id: \"review-failed\"", "id: \"findings\"", "open design questions", "const DESIGN_MODEL = { S: { model: \"sonnet\", effort: \"medium\" }, M: { model: \"sonnet\", effort: \"high\" }, L: { model: \"opus\", effort: \"medium\" }, XL: { model: \"opus\", effort: \"high\" } };", "const designerModel = (s) => DESIGN_MODEL[String(s).toUpperCase()] || DESIGN_MODEL.M;", "const DESIGNER = designerModel(SIZE);", "model: DESIGNER.model, effort: DESIGNER.effort", "model: DESIGNER.model, effort: \"medium\"", "function hasContaminatedKeypoints", "if (d === null || hasContaminatedKeypoints(d))", "never embedded as text/tags", "agentType: \"taskflow:designer\"", "agentType: \"taskflow:design-reviewer\"", "Read the exploration file at ${EXPLORE_PATH} before designing", "per your role", "Apply your full checklist (role definition)", "minorFindings: (review.findings || []).filter((f) => f.severity === \"minor\")"]);
    expectHas(F, ["mcp__taskflow__check-file", "report its lens headers and footers as the tool answers them", "Do not write anything. Check ${EXPLORE_PATH} with mcp__taskflow__check-file (lenses: true)"]);
    // exactly one phase() call per section: Scout, Explore, Scribe, Size, Design
    expect(countLines(F, "phase(\"")).toBe(5);
    expect(followedBy("graphmindExplorePrompt = (s) =>", "`${NO_NARRATION}\\n\\nYou are a read-only codebase explorer", F)).toBe(true);
    expect(followedBy("graphmindRecallPrompt = () =>", "`${NO_NARRATION}", F)).toBe(true);
    expect(followedBy("explorerPrompt = (s) =>", "`${NO_NARRATION}", F)).toBe(true);
    expect(followedBy("sizePrompt =", "`${NO_NARRATION}", F)).toBe(true);
    expectLacks(F, ["difficulty", "resumeNote", "AGENTS", "ROLE", "SKILL_DIR", "SPEC_PATH", "explore:", "wc -c", "MIN_WRITE_RATIO", "minBytes", "expectedBytes", "Recorded project knowledge", "scribePrompt = `${NO_NARRATION}", "explorationBlock", "phase(\"Spec\")", "agent definition", "RESUME", "USER_INPUT", "user_input_required"]);
    // the only agentTypes allowed in the design script: the built-in Explore agent and the three plugin roles
    const allowed = ["agentType: \"Explore\"", "agentType: \"taskflow:explore-scribe\"", "agentType: \"taskflow:designer\"", "agentType: \"taskflow:design-reviewer\""];
    expect(read(F).split("\n").filter((l) => l.includes("agentType") && !allowed.some((a) => l.includes(a)))).toEqual([]);
  });

  test("spec.workflow.js: spec-writer agent, inline reviewer, English, lean carry-forward, specReviewed", () => {
    const F = `${WORKFLOWS}/build-task-spec.workflow.js`;
    expect(nonEmpty(F)).toBe(true);
    expectHas(F, ["export const meta = {", "name: \"build-task-spec\"", "function decodeArgs", "decodeArgs([\"DRAFT_PATH\", \"SPEC_PATH\"], { SIZE: \"\", USER_INPUT: \"\" })", "const SIZE_MODEL = { S: { model: \"sonnet\", effort: \"medium\" }, M: { model: \"sonnet\", effort: \"high\" }, L: { model: \"opus\", effort: \"medium\" }, XL: { model: \"opus\", effort: \"high\" } };", "const SPEC_MODEL = SIZE_MODEL[String(A.SIZE).toUpperCase()] || SIZE_MODEL.M;", "model: SPEC_MODEL.model, effort: SPEC_MODEL.effort", "model: SPEC_MODEL.model, effort: \"medium\"", "specReviewerPrompt = `${NO_NARRATION}", "function reviewSpec", "function writeSpec", "specReviewed: specCheck != null", "lean/YAGNI decisions forward", "English", "specPath: SPEC_PATH"]);
    expect(followedBy("specWriterPrompt = (revision) =>", "`${NO_NARRATION}", F)).toBe(true);
    expectHas(F, ["agentType: \"taskflow:spec-writer\""]);
    expect(countLines(F, "agentType")).toBe(1);
    expectLacks(F, ["difficulty", "AGENTS", "TASK", "EXPLORE_PATH"]);
    expectHas(F, ["severity: { enum: [\"blocking\", \"minor\", \"conflict\"] }", "options: { type: \"array\", items: { type: \"string\" } }", "USER_INPUT", "status: \"user_input_required\"", "reason: \"conflict\"", "reason: \"rounds_exhausted\"", "Binding user decisions (JSON below) override the input document where they differ.", "writeSpec(USER_INPUT || null, \"spec-write\")", "Address exactly these findings and binding user decisions", "7. Conflicts"]);
    expectLacks(F, ["still blocking after one"]);
    expectHas(`${AGENTS}/spec-writer.md`, ["tools: [\"Read\", \"Write\"]", "with the Write tool", "model: sonnet"]);
  });

  test("build-task scripts: meta, decodeArgs fail-fast, NO_NARRATION, no AGENTS map in spec, clean comments", () => {
    expect(ls(WORKFLOWS, ".workflow.js").filter((n) => n.startsWith("build-task-"))).toHaveLength(5);
    for (const n of BT_NAMES) {
      const f = `${WORKFLOWS}/build-task-${n}.workflow.js`;
      expect(nonEmpty(f), f).toBe(true);
      expectHas(f, ["export const meta = {", "function decodeArgs", "args global is "]);
      expect(read(f)).toMatch(new RegExp(`name:[ \\t]*["']build-task-${n}["']`));
      expectHas(f, [NO_NARRATION_CONST]);
      expect(read(f)).toMatch(/stage:[ \t]*["']args["']/);
      expectLacks(f, ["Date.now()", "Math.random()", "new Date()"]);
      if (n === "spec") expectLacks(f, ["agentType: AGENTS."]);
      expect(read(f)).not.toMatch(/^import /m);
      expectEnglishComments(f);
    }
  });

  test("oxlint.config.ts ignores *.workflow.js (top-level await/return, not a standalone module)", () => {
    expectHas("oxlint.config.ts", ["*.workflow.js"]);
  });

  test("designer and planner role files require English output regardless of input language", () => {
    expect(read(`${AGENTS}/designer.md`)).toMatch(/english/i);
    expect(read(`${AGENTS}/planner.md`)).toMatch(/english/i);
  });
});

describe("agents", () => {
  /** Every shipped agent name, from agents/*.md. */
  const allAgents = (): string[] => ls(AGENTS, ".md").map((f) => f.replace(/\.md$/, ""));

  test("every agent file has a matching name frontmatter", () => {
    for (const a of allAgents()) expect(read(`${AGENTS}/${a}.md`)).toMatch(new RegExp(`^name:[ \\t]*${lit(a)}$`, "m"));
  });

  test("all agent files declare a bare model alias", () => {
    for (const a of allAgents()) expect(read(`${AGENTS}/${a}.md`)).toMatch(/^model: (haiku|sonnet|opus)$/m);
  });

  test("all agent descriptions are INTERNAL ONLY (no model auto-selection)", () => {
    for (const a of allAgents()) expectHas(`${AGENTS}/${a}.md`, ["description: INTERNAL ONLY"]);
  });

  test("all agent files forbid narrative text between tool calls", () => {
    for (const a of allAgents()) expectHas(`${AGENTS}/${a}.md`, ["No narrative text between tool calls"]);
  });

  test("every role file except pr-author requires an English final message", () => {
    const others = ls(AGENTS, ".md").filter((f) => f !== "pr-author.md");
    for (const f of others) expectHas(`${AGENTS}/${f}`, ["Write that final message in English, whatever the language of the task or its inputs; commit messages are not covered."]);
    expect(others).toHaveLength(11);
  });

  test("read-only-declared agents carry a least-privilege tools allowlist without Write/Edit", () => {
    for (const a of ["design-reviewer", "ci-monitor", "branch-reviewer"]) {
      expect(read(`${AGENTS}/${a}.md`)).toMatch(/^tools:/m);
      expect(read(`${AGENTS}/${a}.md`)).not.toMatch(/^tools:.*[ \t,[\]"'](Write|Edit)([ \t,[\]"']|$)/m);
    }
  });

  test("decider: opus at effort high, read-only Read/Grep/Glob, answers as a JSON array", () => {
    const F = `${AGENTS}/decider.md`;
    expectHas(F, ["name: decider", "description: INTERNAL ONLY", "model: opus", "effort: high", "tools: [\"Read\", \"Grep\", \"Glob\", \"ToolSearch\", \"mcp__graphmind__gm_search\", \"mcp__graphmind__gm_outline\", \"mcp__graphmind__gm_fn\", \"mcp__graphmind__gm_deps\"]", "You are read-only: never use Write, Edit, NotebookEdit, or a Bash command that changes files or git state.", "\"answer\": \"<option text verbatim or free text>\""]);
    expect(read(F)).not.toMatch(/^tools:.*(Write|Edit|Bash)/m);
  });

  test("decider uses graphmind only with the prompt's flag; decide reads get-environment and passes the flag", () => {
    expectHas(`${AGENTS}/decider.md`, ["When the prompt JSON carries `\"graphmind\": true`", "ToolSearch(query: \"select:mcp__graphmind__gm_search,mcp__graphmind__gm_outline,mcp__graphmind__gm_fn,mcp__graphmind__gm_deps\")", "your absolute primary working directory", "fall back to Read/Grep when a call errors or returns nothing", "No narrative text between tool calls"]);
    const D = `${PLUGIN}/skills/decide/SKILL.md`;
    for (const t of ["AskUserQuestion", "Agent", "ToolSearch", "mcp__taskflow__get-environment"]) expect(read(D)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
    expectHas(D, ["select:mcp__taskflow__get-environment", "ENV.graphmind === true", "\"graphmind\": true", "never stops the decision"]);
    expectLacks(D, ["graphmind which", "select:mcp__graphmind__gm_search\")"]);
  });

  test("branch-reviewer: opus, read-only allowlist with Skill for the review skills, read-only wording, no fix or credit flags", () => {
    const F = `${AGENTS}/branch-reviewer.md`;
    expectHas(F, ["name: branch-reviewer", "description: INTERNAL ONLY", "model: opus", "tools: [\"Read\", \"Grep\", \"Glob\", \"Bash\", \"Skill\", \"ToolSearch\", \"LSP\", \"mcp__graphmind__gm_search\", \"mcp__graphmind__gm_outline\", \"mcp__graphmind__gm_fn\", \"mcp__graphmind__gm_deps\"]", "You are read-only: never use Write or Edit, never run a git command that changes the index, the working tree, refs or the stash, and never ask a skill or CLI to apply fixes or spend credits.", "Report findings only", "never ask the user"]);
    expect(read(F)).not.toMatch(/^tools:.*[ \t,[\]"'](Write|Edit)([ \t,[\]"']|$)/m);
    expectLacks(F, ["--fix", "--use-credits", "ponytailReview", "review-finder", "review-verifier", "fix-applier"]);
  });

  test("worktree-merger checks the current branch before merging, not primary-vs-worktree", () => {
    const F = `${AGENTS}/worktree-merger.md`;
    expectHas(F, ["Before merging anything"]);
    expect(read(F).toLowerCase()).not.toContain("not a worktree");
  });

  test("build-task SKILL.md stays on the current branch when resuming an existing worktree/PR", () => {
    expect(read(`${SKILL}/SKILL.md`).toLowerCase()).toContain("existing worktree");
  });

  test("build-task SKILL.md documents the --skip-branch-check prefix flag", () => {
    expectHas(`${SKILL}/SKILL.md`, ["--skip-branch-check"]);
  });

  test("build-task SKILL.md allowed-tools includes EnterWorktree", () => {
    expect(read(`${SKILL}/SKILL.md`)).toMatch(/^allowed-tools:.*EnterWorktree/m);
  });

  test("build-task step 1 creates a feature/<slug> worktree via EnterWorktree name", () => {
    const F = `${SKILL}/SKILL.md`;
    expectHas(F, ["EnterWorktree` with `name: \"<slug>\"`", "git branch -m \"feature/<slug>\"", "select:EnterWorktree", "git worktree list --porcelain", "check-ignore -q"]);
    // a path-entered `git worktree add` worktree cannot be removed by ExitWorktree
    expectLacks(F, ["git worktree add", "git checkout -b"]);
  });

  test("taskflow docs describe build-task worktree creation", () => {
    expectHas(DEV_NOTES, ["creates a `feature/<slug>` worktree"]);
    expectHas(`${PLUGIN}/README.md`, ["creates a `feature/<slug>` worktree"]);
    expectHas(DISPATCH_RULE, ["only creates a `feature/<slug>` worktree"]);
  });

  test("ci-monitor collects a rerunId per failed job; ci-fixer consumes it", () => {
    for (const f of [`${AGENTS}/ci-monitor.md`, `${AGENTS}/ci-fixer.md`, `${WORKFLOWS}/build-task-ship.workflow.js`]) expectHas(f, ["rerunId"]);
  });

  test("the designer prompt and role file both disambiguate openQuestions as its own structured-output field", () => {
    expectHas(`${WORKFLOWS}/build-task-design.workflow.js`, ["never embedded as text/tags"]);
    expectHas(`${AGENTS}/designer.md`, ["never write `openQuestions` as text or tags"]);
  });
});

describe("model assignment", () => {
  test("workflow model tiers are unpinned to bare aliases with the size-keyed model maps present", () => {
    expectHas(`${WORKFLOWS}/build-task-design.workflow.js`, ["const DESIGN_MODEL = { S: { model: \"sonnet\", effort: \"medium\" }, M: { model: \"sonnet\", effort: \"high\" }, L: { model: \"opus\", effort: \"medium\" }, XL: { model: \"opus\", effort: \"high\" } };", "const designerModel = (s) => DESIGN_MODEL[String(s).toUpperCase()] || DESIGN_MODEL.M;", "model: DESIGNER.model, effort: DESIGNER.effort"]);
    expectHas(`${WORKFLOWS}/build-task-plan.workflow.js`, ["const SIZE_MODEL = { S: { model: \"sonnet\", effort: \"medium\" }, M: { model: \"sonnet\", effort: \"high\" }, L: { model: \"opus\", effort: \"medium\" }, XL: { model: \"opus\", effort: \"high\" } };", "const PLANNER = SIZE_MODEL[String(SIZE).toUpperCase()] || SIZE_MODEL.M;", "model: PLANNER.model, effort: PLANNER.effort"]);
    expect(sweep([WORKFLOWS], /PINNED_OPUS/)).toEqual([]);
  });

  test("the scout schema carries no difficulty; the designer model comes from the Size stage", () => {
    expectHas(`${WORKFLOWS}/build-task-design.workflow.js`, ["required: [\"subsystems\"]", "const DESIGNER = designerModel(SIZE)"]);
    expectLacks(`${WORKFLOWS}/build-task-design.workflow.js`, ["difficulty"]);
  });

  test("no design, spec or plan script mentions fable; each resolves model and effort from the one size table", () => {
    for (const n of ["design", "spec", "plan"]) expectLacks(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["fable"]);
  });

  test("sonnet and haiku workflow assignments stay bare aliases", () => {
    expectHas(`${WORKFLOWS}/build-task-design.workflow.js`, ["explorer: \"haiku\"", "size: \"haiku\""]);
    expectHas(`${WORKFLOWS}/build-task-implement.workflow.js`, ["merger: \"haiku\"", "const implModel = (t) => (t.complexity === \"complex\" ? \"opus\" : \"haiku\");"]);
    expectHas(`${WORKFLOWS}/build-task-plan.workflow.js`, ["model: PLANNER.model, effort: \"medium\""]);
  });

  test("the workflow rule's Model assignment section drops the Opus pin and documents the classifier", () => {
    const s = section(WF_RULE, "## Model assignment");
    expect(s.length).toBeGreaterThan(0);
    expect(s).not.toContain("claude-opus-4-8");
    expect(s).not.toContain("2026-08-12");
    expect(s.toLowerCase()).not.toContain("exception");
    expect(s).toContain("`sonnet`/`haiku`");
    expect(s).toContain("`S → sonnet/medium`, `M → sonnet/high`, `L → opus/medium`, `XL → opus/high`");
    expect(s).not.toContain("fable");
  });

  test("README and the design/delivery usage references carry no pinned model ID and no fable", () => {
    for (const f of [`${PLUGIN}/README.md`, DESIGN_REF, PLAN_REF, `${BT_WF}/implement.md`, `${BT_WF}/ship.md`]) expectLacks(f, ["claude-opus-4-8"]);
    for (const f of [`${PLUGIN}/README.md`, DESIGN_REF, PLAN_REF]) expectLacks(f, ["fable"]);
  });

  test("no claude-opus-4-8 pin survives anywhere in the plugin or its developer notes", () => {
    expect(sweep(TREE, /claude-opus-4-8/)).toEqual([]);
  });
});

describe("dispatch-task skill", () => {
  const F = `${DISPATCH}/SKILL.md`;

  test("dispatch-task SKILL.md exists and is non-empty", () => {
    expect(nonEmpty(F)).toBe(true);
  });

  test("dispatch-task frontmatter declares name and the minimal allowed-tools", () => {
    const fm = /^---\r?\n[\s\S]*?\r?\n---/.exec(read(F))?.[0] ?? "";
    expect(fm.length).toBeGreaterThan(0);
    for (const p of ["name: dispatch-task", "\"Bash\"", "\"AskUserQuestion\""]) expect(fm, p).toContain(p);
    for (const p of ["\"Agent\"", "\"Skill\"", "\"Bash(git:*)\"", "TaskCreate"]) expect(fm, p).not.toContain(p);
  });

  test("dispatch-task takes the task text from $ARGUMENTS, not a named argument", () => {
    const fm = /^---\r?\n[\s\S]*?\r?\n---/.exec(read(F))?.[0] ?? "";
    expect(fm.length).toBeGreaterThan(0);
    expect(fm).not.toMatch(/^arguments:/m);
    expect(read(F)).not.toContain("$task_description");
    expect(read(F).split("$ARGUMENTS")).toHaveLength(2); // exactly one occurrence
  });

  test("dispatch-task is user-only (disable-model-invocation: true)", () => {
    expect(read(F)).toMatch(/^disable-model-invocation:[ \t]*true/m);
  });

  test("dispatch-task skill dir is self-contained (no cross-plugin references)", () => {
    expect(files([DISPATCH]).filter((f) => /coding-toolbox|dispatch-agent|superpowers/i.test(read(f)))).toEqual([]);
  });

  test("dispatch-task supports --model/--effort overrides, defaults sonnet/xhigh, and forces permission-mode auto", () => {
    expectHas(F, ["claude --worktree", "--bg", "--model=<model>", "--effort=<effort>", "sonnet", "xhigh", "--permission-mode auto"]);
  });

  test("dispatch-task validates model/effort as safe bare tokens before shell substitution", () => {
    expectHas(F, ["^[A-Za-z0-9._-]+$"]);
  });

  test("dispatch-task constructs the command line with validated, not raw, model/effort values", () => {
    expectHas(F, ["claude --worktree \"$name\" --model \"<validated-model>\" --effort \"<validated-effort>\" --permission-mode auto --bg"]);
  });

  test("dispatch-task and its rule document worktree.baseRef instead of assuming the default branch unconditionally", () => {
    expectHas(F, ["worktree.baseRef", "\"head\""]);
    expectHas(DISPATCH_RULE, ["worktree.baseRef", "\"head\""]);
  });

  test("the dispatch-task rule documents the --skip-branch-check flag", () => {
    expectHas(DISPATCH_RULE, ["--skip-branch-check"]);
  });

  test("dispatch-task hardens the session name and any interpolated value", () => {
    expectHas(F, ["RANDOM", "date +%s", "^[A-Za-z0-9._-]+$"]);
  });

  test("dispatch-task hands the background session /taskflow:build-task inside a quoted heredoc", () => {
    expectHas(F, ["/taskflow:build-task"]);
    expect(read(F)).toMatch(/<<[ \t]?'DISPATCH_TASK_PROMPT_/);
  });

  test("dispatch-task uses a fixed heredoc delimiter (no fragile per-invocation token)", () => {
    expect(read(F).toLowerCase()).not.toContain("never reuse a fixed literal");
    expect(read(F).toLowerCase()).not.toContain("fresh heredoc");
    expect(read(F)).toMatch(/<<[ \t]?'DISPATCH_TASK_PROMPT_EOF'/);
  });

  test("dispatch-task cuts a properly named feature/<slug> branch before invoking build-task", () => {
    expectHas(F, ["git checkout -b", "feature/<"]);
  });

  test("dispatch-task payload passes --skip-branch-check to build-task", () => {
    expectHas(F, ["/taskflow:build-task --skip-branch-check"]);
  });

  test("plugin README lists dispatch-task in the Skills section", () => {
    expectHas(`${PLUGIN}/README.md`, ["| `dispatch-task`"]);
  });
});

describe("review-task skill", () => {
  const F = `${REVIEW_TASK}/SKILL.md`;

  test("review-task SKILL.md exists and is non-empty", () => {
    expect(nonEmpty(F)).toBe(true);
  });

  test("review-task frontmatter: name, description, argument-hint; model-invocable; not forked", () => {
    expect(read(F)).toMatch(/^name:[ \t]*review-task$/m);
    expect(read(F)).toMatch(/^description:/m);
    expect(read(F)).toMatch(/^argument-hint:/m);
    expect(read(F)).not.toMatch(/^disable-model-invocation:[ \t]*true/m);
    expect(read(F)).not.toMatch(/^context:[ \t]*fork/m);
  });

  test("review-task allowed-tools includes Bash, Skill, ToolSearch, Workflow and get-environment", () => {
    for (const t of ["Bash", "Skill", "ToolSearch", "Workflow", "mcp__taskflow__get-environment"]) expect(read(F)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
  });

  test("review-task parses --size and --spec, sizes itself, maps size to level, reads the environment and runs the stage workflow by name", () => {
    expectHas(F, ["--size=", "mcp__taskflow__size-task", "own reasoning", "Review level: <level> (size <X>)", "`S` → `medium`, `M` → `high`, `L` → `xhigh`, `XL` → `max`", "git status --porcelain", "git add -A", "--spec=", "Invalid --spec \"<v>\": no such file.", "realpath", "taskflow:review-task-stages", "select:mcp__taskflow__get-environment", "mcp__taskflow__get-environment", "Never use `scriptPath`", "Environment: jev-api <yes|no>, graphmind <yes|no>, ponytail-review <yes|no>, coderabbit <yes|no>, chisle-review <yes|no>", "object of six booleans, `jevApi`, `graphmind`, `ponytail`, `coderabbit`,", "all six `false`", "workflows/review.md", "MODE: \"full\"", "MODE: \"fix\"", "[object Object]", "Commit pending changes before review", "Apply leftover review changes", "Plugin root: ${CLAUDE_PLUGIN_ROOT}", "args global is undefined"]);
    expectLacks(F, ["--fix", "--use-credits", "ponytailReview", "scriptPath:", "Apply code-review fixes", "advisor"]);
    expectLacks(`${REVIEW_TASK}/workflows/review.md`, ["advisor"]);
    expectLacks(`${WORKFLOWS}/review-task-stages.workflow.js`, ["advisor"]);
    expectHas(`${PLUGIN}/README.md`, ["as one JSON object of six booleans: `jevApi` (jev-api's `request` tool is listed), `graphmind`"]);
    const size = read(F).indexOf("then the `--size=<v>` token");
    expect(size).toBeGreaterThan(-1);
    expect(size).toBeLessThan(read(F).indexOf("then the `--spec=<path>` token"));
  });

  test("review-task SKILL.md has no load-time exclamation-backtick sequence and mentions Co-Authored-By only to forbid it", () => {
    expectLacks(F, ["!`"]);
    const lines = read(F).split("\n").filter((l) => l.includes("Co-Authored-By"));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l).toMatch(/\bno\b/i);
  });

  test("review-task decides spec conflicts through decide and re-enters the workflow in fix mode", () => {
    expectHas(F, ["\"id\": \"simplify-<short hash>\"", "The simplify commit reverses a spec decision. Keep it or revert it?", "\"options\": [\"Keep\", \"Revert with git revert\"]", "git revert --no-edit <hash>", "Fix this finding against the spec, or keep the spec's implementation?", "\"options\": [\"Fix against the spec\", \"Keep the spec implementation\"]", "\"context\": \"<severity> <file>:<line> <title>\"", "review-task: <stage>: <error>"]);
  });

  test("review-task re-attaches a tip-detached HEAD in steps 8a and 10a after each workflow return and refuses to commit off the branch in step 11", () => {
    const t = read(F);
    expectHas(F, ["## 8a. Re-attach", "## 10a. Re-attach", "git switch <BRANCH_NAME>", "make no commit and never reset, stash or check out anything", "Apply leftover review changes", "git status --porcelain", "git add -A"]);
    const h8 = t.indexOf("## 8. Workflow");
    const h8a = t.indexOf("## 8a. Re-attach");
    const h9 = t.indexOf("## 9. Spec decisions");
    const h10 = t.indexOf("## 10. Decided fixes");
    const h10a = t.indexOf("## 10a. Re-attach");
    const h11 = t.indexOf("## 11. Final check");
    const h12 = t.indexOf("## 12. Report");
    expect(h8).toBeGreaterThan(-1);
    expect(h8a).toBeGreaterThan(h8);
    expect(h8a).toBeLessThan(h9);
    expect(h10a).toBeGreaterThan(h10);
    expect(h10a).toBeLessThan(h11);
    // `git switch` appears once, in step 8a; step 11 holds the refusal only
    expect(t.match(/git switch/g)).toHaveLength(1);
    expect(t.indexOf("git switch <BRANCH_NAME>")).toBeGreaterThan(h8a);
    expect(t.indexOf("git switch <BRANCH_NAME>")).toBeLessThan(h9);
    expect(t.slice(h11, h12)).not.toContain("git switch");
    expect(t.slice(h8, h8a)).toContain("step 8a");
    expect(t.slice(h10, h10a)).toContain("step 10a");
  });

  test("review-task takes --headless, strips it before --size and routes decisions through taskflow:decide", () => {
    expect(read(F)).toMatch(/^argument-hint: "\[--headless\] \[--size=S\|M\|L\|XL\] \[--spec=<path>\] \[base ref\]"$/m);
    for (const t of ["AskUserQuestion", "Agent"]) expect(read(F)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
    expectHas(F, ["## Decisions", "Skill(skill: \"taskflow:decide\", args: \"[--headless] <JSON>\")", "`DECISIONS:`", "never call `AskUserQuestion` directly", "`Decided ...`"]);
    const strip = read(F).indexOf("Strip `--headless` first");
    expect(strip).toBeGreaterThan(-1);
    expect(strip).toBeLessThan(read(F).indexOf("then the `--size=<v>` token"));
    // AskUserQuestion survives only in allowed-tools and the never-call sentence
    for (const l of read(F).split("\n").filter((x) => x.includes("AskUserQuestion"))) expect(l).toMatch(/^allowed-tools:|never call `AskUserQuestion` directly/);
  });
});

describe("decide skill", () => {
  const F = `${PLUGIN}/skills/decide/SKILL.md`;

  test("decide frontmatter: name, AskUserQuestion and Agent allowed, model-invocable, inline", () => {
    expect(read(F)).toMatch(/^name:[ \t]*decide$/m);
    for (const t of ["AskUserQuestion", "Agent"]) expect(read(F)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
    expect(read(F)).not.toMatch(/^disable-model-invocation:[ \t]*true/m);
    expect(read(F)).not.toMatch(/^context:[ \t]*fork/m);
  });

  test("decide body: --headless, advisor first, taskflow:decider fallback, DECISIONS line, error texts, no exclamation-backtick", () => {
    expectHas(F, ["--headless", "advisor()", "taskflow:decider", "DECISIONS:", "decide: invalid input:", "decide: no headless decision:", "Decided <id>: <answer> (<BY>: <reason>)", "Headless never falls back to `AskUserQuestion`"]);
    expectLacks(F, ["!`"]);
    expectHas(F, ["# decide — one decision step for taskflow's skills", "build-task, design-task, review-task, spec-task and plan-task"]);
  });
});

describe("spec-task and plan-task skills", () => {
  const SKILLS = [
    { name: "spec-task", input: "draft", dir: SPEC_TASK, ref: SPEC_REF, script: "taskflow:build-task-spec", extra: ["`reviewed` = `REVIEWED`", "\"id\": \"intent\"", "Does this spec match the approved design?", "draft-"] },
    { name: "plan-task", input: "spec", dir: PLAN_TASK, ref: PLAN_REF, script: "taskflow:build-task-plan", extra: ["Hand-over values: `path` = `OUTPUT_PATH`", "select:mcp__taskflow__get-environment", "ENV.graphmind === true", "ENV.jevApi === true", "git rev-parse --show-toplevel", "Does this plan implement the approved spec?", "spec-"] },
  ];
  for (const s of SKILLS) {
    const F = `${s.dir}/SKILL.md`;

    test(`${s.name} SKILL.md: contract, sizing, decide routing, resume cap, acceptance and RESULT line`, () => {
      expect(nonEmpty(F)).toBe(true);
      expect(read(F)).toMatch(new RegExp(`^name: ${s.name}$`, "m"));
      expect(read(F)).toMatch(new RegExp(`^argument-hint: "\\[--headless\\] \\[--size=S\\|M\\|L\\|XL\\] <${s.input} path>"$`, "m"));
      for (const t of ["Read", "Workflow", "ToolSearch", "Skill", "mcp__taskflow__size-task"]) expect(read(F)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
      expectHas(F, [`name: ${s.name}`, "[--headless] [--size=S|M|L|XL]", "Invalid --size \"<v>\": use S, M, L or XL.", "taskflow:decide", "Skill(skill: \"taskflow:decide\", args: \"[--headless] <JSON>\")", "`DECISIONS:`", "select:mcp__taskflow__size-task", "Size: <SIZE> (from --size)", "own reasoning", "user_input_required", "conflict", "rounds_exhausted", "Run another correction round", "Accept the", "`{id, question, answer}`", "the pipeline files stay out of this conversation", "\"Stop\"", "\"Yes — proceed\", \"No — needs changes\"", "did not converge after 3 resumes", "rejected the", "Print no `RESULT:` line and no JSON", "is not the end of the turn", "Hand-over values:", s.script, "args global is undefined", "Never use `scriptPath`", "Plugin root: ${CLAUDE_PLUGIN_ROOT}", "DECISIONS_SO_FAR", "`Decided ...`", `${s.name}: `, "workflows/"]);
      expectHas(F, s.extra);
      expectLacks(F, ["!`", "context: fork", "disable-model-invocation"]);
      // AskUserQuestion appears only in the never-call sentence
      for (const l of read(F).split("\n").filter((x) => x.includes("AskUserQuestion"))) expect(l).toMatch(/never call `AskUserQuestion` directly/);
    });

    test(`${s.name} ships its usage reference with the resume contract`, () => {
      expect(nonEmpty(s.ref)).toBe(true);
      expectHas(s.ref, ["`USER_INPUT`", "`user_input_required`"]);
    });
  }
});

describe("design-task skill", () => {
  const F = `${DESIGN_TASK}/SKILL.md`;

  test("design-task SKILL.md: contract, workflow run, decide routing, designer-only dispatch, acceptance and RESULT line", () => {
    expect(nonEmpty(F)).toBe(true);
    expect(read(F)).toMatch(/^name: design-task$/m);
    expect(read(F)).toMatch(/^argument-hint: "\[--headless\] <task prompt>"$/m);
    for (const t of ["Read", "Bash", "Workflow", "ToolSearch", "Skill", "Agent"]) expect(read(F)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
    expectHas(F, ["taskflow:build-task-design", "args global is undefined", "Never use `scriptPath`", "Plugin root: ${CLAUDE_PLUGIN_ROOT}", "Skill(skill: \"taskflow:decide\", args: \"[--headless] <JSON>\")", "`DECISIONS:`", "context: whyItMatters", "Re-run explore", "Retry the design", "Run another design round", "subagent_type: \"taskflow:designer\"", "There is no StructuredOutput tool in this run", "<openQuestions", "DECISIONS_SO_FAR", "\"id\": \"intent\"", "\"Yes — proceed\", \"No — needs changes\"", "\"id\": \"changes\"", "headless design did not converge after 3 re-runs", "headless intent check rejected the design without corrections", "Print no `RESULT:` line and no JSON", "is not the end of the turn", "Hand-over values:", "design-task: missing task prompt", "Size: <sizeLine>", "`Decided ...`", "workflows/design.md", "select:mcp__taskflow__get-environment", "ENV.graphmind === true", "explore-<slug>.md", "draft-<slug>.md"]);
    expectLacks(F, ["!`", "context: fork", "disable-model-invocation", "--size="]);
    // AskUserQuestion appears only in the never-call sentence
    for (const l of read(F).split("\n").filter((x) => x.includes("AskUserQuestion"))) expect(l).toMatch(/never call `AskUserQuestion` directly/);
  });

  test("design-task ships the design script's usage reference with the merged contract", () => {
    expect(nonEmpty(DESIGN_REF)).toBe(true);
    expectHas(DESIGN_REF, ["taskflow:build-task-design", "args global is undefined", "const args = { … }", "stage: 'args'", "`TASK`", "`EXPLORE_PATH`", "`DRAFT_PATH`", "`GRAPHMIND_AVAILABLE`", "`REPO_PATH`", "`explorePath`", "`subsystems`", "`blocked`", "`minorFindings`", "haiku", "with the Write tool", "`GRAPHMIND_AVAILABLE` only adds a hint to the designer and design-reviewer prompts", "`taskflow:explore-scribe`", "`## Lens: <name>`", "`_End of lens: <name>_`", "| `Scout`", "| `Explore`", "| `Scribe`", "`graphmind memory`", "mcp__taskflow__size-task", "never by re-running this script's Design stage"]);
    expectLacks(DESIGN_REF, ["claude-opus-4-8", "design-to-spec", "`RESUME`", "`USER_INPUT`", "`user_input_required`", "heredoc", "90%", "wc -c", "that count plus one", "byte count is verified", "Recorded project knowledge"]);
  });
});

describe("ship merge-state remediation wiring", () => {
  const SHIP = `${WORKFLOWS}/build-task-ship.workflow.js`;

  test("SHIP_RESULT declares optional mergeState enum; status enum unchanged", () => {
    expectHas(SHIP, ["mergeState: { enum: [\"clean\", \"rebased\", \"resolved\", \"unknown\"] }", "required: [\"status\"]"]);
  });

  test("ship script decodes PLUGIN_ROOT, threads the ship-pr path into the shipper prompt, blocks without it and guards platform", () => {
    expectHas(SHIP, ["PLUGIN_ROOT", "bin/ship-pr.mjs", "created.mergeState", "created.platform !== \"github\"", "run it with node, never bash", "PLUGIN_ROOT is empty or unresolved"]);
    expectLacks(SHIP, ["ship-ensure-mergeable.mjs", "skip the mergeability step"]);
  });

  test("ship script's final ship comment documents the optional mergeState field", () => {
    expectHas(SHIP, ["mergeState?"]);
  });

  test("shipper writes the title file, runs ship-pr.mjs once and returns its mergeState", () => {
    expectHas(`${AGENTS}/shipper.md`, ["ship-pr.mjs", "mergeState", "--title-file", ".title", "--merge-check", "Read it first if it already exists", "600000", "Never run it a second time"]);
    expectLacks(`${AGENTS}/shipper.md`, ["mergeStateStatus", "detailed_merge_status", "gh pr", "glab mr", "gh api", "glab api", "git push"]);
  });

  test("shipper runs ship-pr.mjs with node, never bash", () => {
    expectHas(`${AGENTS}/shipper.md`, ["`node \"<resolved ship-pr.mjs path>\" \"<branch>\" \"<base>\" --title-file \"<bodyPath>.title\" --body-file \"<bodyPath>\" --merge-check`"]);
    // any shell interpreter before the script path, quoted or not, brings the bug back
    expect(read(`${AGENTS}/shipper.md`)).not.toMatch(/\b(ba)?sh\s+"?<resolved/);
    expectHas(`${BT_WF}/ship.md`, ["`node \"<PLUGIN_ROOT>/bin/ship-pr.mjs\"`"]);
  });

  test("build-task injects CLAUDE_PLUGIN_ROOT and passes PLUGIN_ROOT to the delivery workflow", () => {
    expectHas(`${SKILL}/SKILL.md`, ["CLAUDE_PLUGIN_ROOT", "PLUGIN_ROOT", "`bin/ship-pr.mjs` path from it"]);
    expectLacks(`${SKILL}/SKILL.md`, ["ship-ensure-mergeable", "degrades to `mergeState: 'unknown'`"]);
  });

  test("build-task captures the plugin root via bare substitution, never a load-time shell injection", () => {
    expectHas(`${SKILL}/SKILL.md`, ["Plugin root: ${CLAUDE_PLUGIN_ROOT}"]);
    // the load-time preprocessor ignores markdown code spans: the two-char sequence must be absent from both bodies
    expectLacks(`${SKILL}/SKILL.md`, ["!`"]);
    expectLacks(`${DISPATCH}/SKILL.md`, ["!`"]);
  });

  test("no reverted-alternative pr_stale/pr_conflict strings survive anywhere in the plugin", () => {
    expect(sweep(TREE, /pr_stale|pr_conflict/)).toEqual([]);
  });

  test("the agent roster is exactly 12 *.md files", () => {
    expect(ls(AGENTS, ".md")).toHaveLength(12);
  });

  test("plugin README and layout document the review-task skill", () => {
    expectHas(`${PLUGIN}/README.md`, ["| `review-task`", "skills/review-task/", "/taskflow:review-task"]);
    expectLacks(`${PLUGIN}/README.md`, ["changes-review", "changes-audit", "build-task-review.workflow.js", "review-finder", "fix-applier", "ponytailReview"]);
  });

  test("CLAUDE.md boundary rule covers review-task, its size → level table and the 12 agents", () => {
    expectHas(DEV_NOTES, ["skills/review-task/", "12 static role prompts", "review-task's `review-task-stages` script for `branch-reviewer`", "`S` → `medium`, `M` → `high`, `L` → `xhigh`, `XL` → `max`", "(../development/wiki/plugins/taskflow/design/review-task.md)"]);
    expectLacks(DEV_NOTES, ["changes-review", "changes-audit", "build-task-review.workflow.js", "13 static role prompts", "fix-applier", "review-finder"]);
  });
});

describe("PR/MR body handoff (pr-author → shipper)", () => {
  const SHIP = `${WORKFLOWS}/build-task-ship.workflow.js`;

  test("build-task passes SCRATCH_DIR to the delivery workflow", () => {
    expectHas(`${SKILL}/SKILL.md`, ["SCRATCH_DIR"]);
  });

  test("PR_TEXT schema hands off bodyPath, not an inline body", () => {
    expectHas(SHIP, ["bodyPath: { type: \"string\" }", "required: [\"title\", \"bodyPath\"]"]);
    // word boundary: a plain "prText.body" would match the surviving prText.bodyPath
    expect(read(SHIP)).not.toMatch(/prText\.body\b/);
    expectLacks(SHIP, ["<<<BODY"]);
  });

  test("ship-pr hands the PR/MR body over by file, never retyping it", () => {
    expectHas("taskflow/src/bin/ship-pr.ts", ["-F", "body=@", "--body-file=", "--description="]);
    expectLacks("taskflow/src/bin/ship-pr.ts", ["body=${", "-f body"]);
    expectHas(`${AGENTS}/shipper.md`, ["--body-file \"<bodyPath>\""]);
  });

  test("pr-author writes the body to a file with the Write tool and returns bodyPath", () => {
    const F = `${AGENTS}/pr-author.md`;
    expectHas(F, ["bodyPath", "**Write tool**"]);
    expectLacks(F, ["Return the title and body through the structured output schema", "heredoc", "NEVER the Write or Edit tool", "universal-format"]);
    expect(read(F).toLowerCase()).not.toContain("bash redirection");
    expectHas(`${BT_WF}/ship.md`, ["with the Write tool (one retry)"]);
  });
});

describe("test-evidence handoff (implementer → reviewer)", () => {
  const IMPL = `${WORKFLOWS}/build-task-implement.workflow.js`;

  test("IMPL_RESULT hands off testEvidencePath, not an inline testEvidence transcript", () => {
    expectHas(IMPL, ["testEvidencePath: { type: \"string\" }", "\"testEvidencePath\", \"deviations\""]);
    expectLacks(IMPL, ["\"worktreePath\", \"testEvidence\", \"deviations\"", "testEvidence: { type: \"string\" }"]);
  });

  test("implementer keeps its pinned prompt head and redirects test evidence to the derived path", () => {
    expect(followedBy("implementerPrompt = (t, isolated) =>", "`${NO_NARRATION}", IMPL)).toBe(true);
    expectHas(IMPL, ["tevPathFor", "\"test-evidence-\" + BRANCH_SLUG + \"-task-\"", "BRANCH_SLUG = BRANCH_NAME.replace(/[^A-Za-z0-9._-]/g, \"_\")", "| tee \"<path>\"", "drops any earlier run's content"]);
    expectLacks(IMPL, ["test-evidence-task-"]);
    expect(read(IMPL).toLowerCase()).toContain("bash redirection");
  });

  test("reviewer reads test evidence from the file named by testEvidencePath", () => {
    expect(followedBy("reviewerPrompt = (t, implReport, isolated) =>", "`${NO_NARRATION}", IMPL)).toBe(true);
    expectHas(IMPL, ["named by testEvidencePath"]);
  });

  test("implement script isolates and merges only multi-task waves", () => {
    expectHas(IMPL, ["isolated ? { isolation: \"worktree\" } : {}", "runTask(waveTasks[0], false)", "runTask(t, true)", "if (isolated && approved.length)", "single-task wave: no worktree, no merge step"]);
    expectLacks(IMPL, ["even for wave size 1"]);
  });

  test("implement reference documents single-task waves, not always-isolated", () => {
    expectHas(`${BT_WF}/implement.md`, ["single-task wave"]);
    expectLacks(`${BT_WF}/implement.md`, ["even for single-task waves"]);
    expectHas(`${BT_WF}/implement.md`, ["test-evidence-<branch slug>-task-<id>.txt", "each run overwrites the file"]);
    expectLacks(`${BT_WF}/implement.md`, ["test-evidence-task-"]);
  });
});

describe("ship merge-state documentation", () => {
  test("ship reference records mergeState in the ship contract and the auto-remediation roles", () => {
    expectHas(`${BT_WF}/ship.md`, ["mergeState?", "ship-pr", "standalone tool"]);
    expect(read(`${BT_WF}/ship.md`).toLowerCase()).toContain("never merges the pr/mr itself");
  });

  test("README shipper row and file tree document bin/ship-pr.mjs and bin/ship-ensure-mergeable.mjs", () => {
    expectHas(`${PLUGIN}/README.md`, ["ship-ensure-mergeable.mjs", "ship-pr.mjs", "Runs `bin/ship-pr.mjs`"]);
    expect(read(`${PLUGIN}/README.md`).toLowerCase()).toContain("merge-state");
  });

  test("CLAUDE.md documents ship-pr.mjs, the standalone ship-ensure-mergeable.mjs and the shared module alongside the 12-agent roster", () => {
    expectHas(DEV_NOTES, ["ship-ensure-mergeable.mjs", "ship-pr.mjs", "src/bin/mergeable.ts", "standalone", "`ship-pr.test.ts`", "`mergeable.test.ts`", "12 static role prompts", "`branch-reviewer` one of Read, Grep, Glob, Bash, `Skill`, `ToolSearch`, `LSP` and the graphmind tools"]);
    expectLacks(DEV_NOTES, ["the one script is built from", "`shipper` runs it before the ci-monitor loop"]);
  });
});

describe("decide documentation", () => {
  const PAGE = "development/wiki/plugins/taskflow/design/decide.md";

  test("README documents the decide skill, --headless and the decider agent", () => {
    expectHas(`${PLUGIN}/README.md`, ["| `decide`", "| `decider`", "decide/", "decider.md", "12 agents", "/taskflow:build-task --headless", "| `branch-reviewer`", "branch-reviewer.md"]);
  });

  test("CLAUDE.md names skills/decide/, the decider agent and the wiki page; build-task no longer owns AskUserQuestion", () => {
    expectHas(DEV_NOTES, ["skills/decide/", "(../development/wiki/plugins/taskflow/design/decide.md)", "`taskflow:decider`", "routes every decision through `decide`", "or the decide skill for `decider`"]);
    expectLacks(DEV_NOTES, ["owns `AskUserQuestion` checkpoints", "Each has one caller, its build-task script."]);
  });

  test("the wiki records why decide exists, the headless order and the unverified points", () => {
    expectHas(PAGE, ["# decide", "`DECISIONS: [{id, answer}]`", "## Headless: advisor first, then the decider agent", "## Not verified", "(docs)"]);
    expectHas("development/wiki/plugins/taskflow/index.md", ["(design/decide.md)"]);
    expectHas("development/wiki/log.md", ["taskflow 3.1.0: decide skill and --headless"]);
  });
});

describe("ponytail design-phase enforcement", () => {
  test("designer prompt embeds the ponytail reuse ladder and the never-trim carve-out", () => {
    const md = read(`${AGENTS}/designer.md`);
    expect(md.toLowerCase()).toContain("reuse ladder");
    expect(md.toLowerCase()).toContain("stdlib");
    expect(md.toLowerCase()).toContain("no unrequested abstractions");
    expect(md).toContain("USER DECISION");
  });

  test("design-reviewer checklist includes the over-engineering (ponytail) item 8", () => {
    expect(read(`${AGENTS}/design-reviewer.md`).toLowerCase()).toContain("over-engineering (ponytail)");
    expect(read(`${AGENTS}/design-reviewer.md`)).toMatch(/^8\./m);
  });

  test("the spec-writer prompt carries the draft's lean/YAGNI decisions forward", () => {
    expect(read(`${WORKFLOWS}/build-task-spec.workflow.js`).toLowerCase()).toContain("lean/yagni decisions forward");
  });

  test("the ten build-task roles and review-task's branch-reviewer are plugin agents (INTERNAL ONLY, no-narration paragraph); no role files remain", () => {
    for (const r of ["designer", "design-reviewer", "planner", "spec-writer", "worktree-merger", "pr-author", "shipper", "ci-monitor", "ci-fixer", "explore-scribe", "branch-reviewer"]) {
      const f = `${AGENTS}/${r}.md`;
      expect(nonEmpty(f), f).toBe(true);
      expect(existsSync(abs(`${SKILL}/roles/${r}.md`))).toBe(false);
      expectHas(f, [`name: ${r}`, "description: INTERNAL ONLY", "No narrative text between tool calls"]);
      expect(read(f)).toMatch(/^model: (haiku|sonnet|opus)$/m);
      expectLacks(f, ["design-to-spec", "spec-driven-delivery"]);
    }
    expectHas(`${AGENTS}/design-reviewer.md`, ["You are read-only: never use Write, Edit, NotebookEdit, or a Bash command that changes files or git state."]);
    expectHas(`${AGENTS}/explore-scribe.md`, ["tools: [\"Read\", \"Write\", \"ToolSearch\", \"mcp__taskflow__check-file\"]", "model: haiku"]);
    expect(existsSync(abs(`${WORKFLOWS}/design-to-spec.workflow.js`))).toBe(false);
  });

  test("pr-author documents the Lean review heading fed from the ponytail pass", () => {
    expect(read(`${AGENTS}/pr-author.md`).toLowerCase()).toContain("lean review");
  });
});

describe("graphmind", () => {
  test("plan script threads graphmind into the planner", () => {
    expectHas(`${WORKFLOWS}/build-task-plan.workflow.js`, ["GRAPHMIND_AVAILABLE", "mcp__graphmind__gm_search", "project: \"${REPO}\"", "GRAPHMIND_AVAILABLE=true requires a non-empty absolute REPO_PATH"]);
  });

  test("build-task reads graphmind from get-environment once and threads it to both workflows", () => {
    expectHas(`${SKILL}/SKILL.md`, ["select:mcp__taskflow__get-environment", "ENV.graphmind === true", "GRAPHMIND_AVAILABLE, REPO_PATH}"]);
  });

  test("reference docs document GRAPHMIND_AVAILABLE and REPO_PATH for the design script and the plan script", () => {
    for (const f of [DESIGN_REF, PLAN_REF]) expectHas(f, ["`GRAPHMIND_AVAILABLE`", "`REPO_PATH`"]);
  });

  test("the workflow rule documents the conditional graphmind path and README mentions graphmind", () => {
    expectHas(WF_RULE, ["## Conditional graphmind path (build-task explorers, delivery planner)", "graphmindExplorePrompt"]);
    expectHas(`${PLUGIN}/README.md`, ["the `get-environment` tool runs `graphmind which`"]);
  });

  test("taskflow carries no repo-explorer references", () => {
    for (const p of ["repo-explorer", "EXPLORE_TOOL_AVAILABLE", "explore_repository"]) expect(sweep(TREE, new RegExp(lit(p), "i")), p).toEqual([]);
  });
});

describe("build-task delivery scripts", () => {
  test("plan.workflow.js: SIZE-keyed planner model, planner role file, no classifier, status exit contract", () => {
    const F = `${WORKFLOWS}/build-task-plan.workflow.js`;
    expect(nonEmpty(F)).toBe(true);
    expectHas(F, ["name: \"build-task-plan\"", "decodeArgs([\"SPEC_PATH\", \"PLAN_PATH\"]", "const SIZE_MODEL = { S: { model: \"sonnet\", effort: \"medium\" }, M: { model: \"sonnet\", effort: \"high\" }, L: { model: \"opus\", effort: \"medium\" }, XL: { model: \"opus\", effort: \"high\" } };", "const PLANNER = SIZE_MODEL[String(SIZE).toUpperCase()] || SIZE_MODEL.M;", "model: PLANNER.model, effort: PLANNER.effort", "model: PLANNER.model, effort: \"medium\"", "agentType: \"taskflow:planner\"", "planCheckerPrompt = `${NO_NARRATION}", "GRAPHMIND_AVAILABLE", "mcp__graphmind__gm_search", "project: \"${REPO}\"", "GRAPHMIND_AVAILABLE=true requires a non-empty absolute REPO_PATH", "must be an absolute path", "return { status: \"complete\", planPath: PLAN_PATH, plannerModel: PLANNER_MODEL };", "stage: \"Plan\", error: planned.reason, planPath: PLAN_PATH, plannerModel: PLANNER_MODEL"]);
    expectLacks(F, ["classify", "CLASSIFY_SCHEMA", "difficulty", "PINNED_OPUS", "agent definition", "stage: \"done\"", "hardest"]);
    expectHas(F, ["USER_INPUT: \"\"", "severity: { enum: [\"blocking\", \"minor\", \"conflict\"] }", "options: { type: \"array\", items: { type: \"string\" } }", "status: \"user_input_required\"", "reason: \"conflict\"", "reason: \"rounds_exhausted\"", "Binding user decisions (JSON below) override the input document where they differ.", "plannerPrompt(USER_INPUT || null)", "Apply exactly these findings and binding user decisions", "5. Conflicts", "plan-task/SKILL.md"]);
    expectLacks(F, ["still blocking after one", "build-task/SKILL.md"]);
  });

  test("plan.md documents the plan script contract and the size-to-model table", () => {
    const F = PLAN_REF;
    expect(nonEmpty(F)).toBe(true);
    expectHas(F, ["taskflow:build-task-", "args global is undefined", "const args = { … }", "stage: 'args'", "`SPEC_PATH`", "`PLAN_PATH`", "`SIZE`", "`GRAPHMIND_AVAILABLE`", "`REPO_PATH`", "`planPath`", "`plannerModel`", "`sonnet`/`high`", "`opus`/`medium`", "`opus`/`high`", "taskflow:planner", "## Contents", "## Preconditions"]);
    expectLacks(F, ["claude-opus-4-8", "spec-driven-delivery", "design-to-spec"]);
    expectHas(F, ["`USER_INPUT`", "`user_input_required`", "`conflict`", "`rounds_exhausted`", "plan-task"]);
    expectLacks(F, ["still blocking after one revision round", "probed once by build-task"]);
    expectHas(F, ["## Verification toolchain", "check 6"]);
  });

  test("implement.workflow.js: plan loader with validation, wave rules, merger role file, Write scribe with Write retry, uniform returns", () => {
    const F = `${WORKFLOWS}/build-task-implement.workflow.js`;
    expect(nonEmpty(F)).toBe(true);
    expectHas(F, ["name: \"build-task-implement\"", "decodeArgs([\"PLAN_PATH\", \"IMPLEMENT_PATH\", \"BRANCH_NAME\", \"SCRATCH_DIR\"]", "must be an absolute path", "loader: \"haiku\"", "merger: \"haiku\"", "scribe: \"haiku\"", "const implModel = (t) => (t.complexity === \"complex\" ? \"opus\" : \"haiku\");", "complex: \"sonnet\"", "label: \"load-plan\"", "label: \"load-plan:retry\"", "required: [\"constraints\", \"tasks\", \"taskHeadings\"]", "p.tasks.length === p.taskHeadings", "could not load the plan tasks from PLAN_PATH", "agentType: \"taskflow:worktree-merger\"", "protocol, and toplevel self-report per your role definition.", "testEvidencePath: { type: \"string\" }", "\"testEvidencePath\", \"deviations\"", "tevPathFor", "\"test-evidence-\" + BRANCH_SLUG + \"-task-\"", "BRANCH_SLUG = BRANCH_NAME.replace(/[^A-Za-z0-9._-]/g, \"_\")", "named by testEvidencePath", "isolated ? { isolation: \"worktree\" } : {}", "runTask(waveTasks[0], false)", "runTask(t, true)", "if (isolated && approved.length)", "single-task wave: no worktree, no merge step", "async function persist(path, obj)", "w.bytes === expectedBytes || w.bytes === expectedBytes + 1", "label: \"persist:retry\"", "with the Write tool", "agent(prompt, { ...opts, label: \"persist:retry\" })", "could not write IMPLEMENT_PATH — all tasks are committed on ", "return { status: \"complete\", implementPath: IMPLEMENT_PATH, tasks: taskList, waves, minorFindings: minorLedger };", "tasks: [], waves: [], results: [], minorFindings: []"]);
    for (const p of ["implementerPrompt = (t, isolated) =>", "reviewerPrompt = (t, implReport, isolated) =>", "fixerPrompt = (t, findings, worktreePath, branch) =>"]) expect(followedBy(p, "`${NO_NARRATION}", F), p).toBe(true);
    expect(read(F).toLowerCase()).toContain("bash redirection");
    // one definition plus one use in each of the implementer, reviewer, fixer, gate and gate fixer prompts
    expect(countLines(F, "BASH_SHAPE_HINT")).toBe(6);
    expect(countLines(F, "${BASH_SHAPE_HINT}")).toBe(5);
    expectHas(F, ["const BASH_SHAPE_HINT = \"Bash commands: the worktree-isolation guard refuses $(...), ${!var}, git -C and a cd to a computed path before git", "into a file in \" + SCRATCH_DIR + \" with the Write tool"]);
    expectLacks(F, ["TASKFLOW_JSON_EOF", "<<'", "WRITE_VIA_BASH_NOT_WRITE_EDIT", "NEVER the Write or Edit tool", "retryPrompt", "classify", "PINNED_OPUS", "difficulty", "agent definition", "stage: \"done\"", "even for wave size 1", "tasks.length > 4", "SPEC_PATH", "BASE_BRANCH", "\"worktreePath\", \"testEvidence\", \"deviations\"", "testEvidence: { type: \"string\" }"]);
    // every return after the args check carries tasks, waves and minorFindings
    expect(read(F).split("\n").filter((l) => l.includes("stage: \"Implement\"") && !/tasks: .*waves.*minorFindings/.test(l))).toEqual([]);
  });

  test("implement.md documents the implement script contract and the wave rules", () => {
    const F = `${BT_WF}/implement.md`;
    expect(nonEmpty(F)).toBe(true);
    expectHas(F, ["taskflow:build-task-", "args global is undefined", "const args = { … }", "stage: 'args'", "`PLAN_PATH`", "`IMPLEMENT_PATH`", "`BRANCH_NAME`", "`SCRATCH_DIR`", "`implementPath`", "`tasks`", "`waves`", "`minorFindings`", "`results`", "single-task wave", "taskflow:worktree-merger", "taskResults", "## Contents", "## Preconditions"]);
    expectLacks(F, ["claude-opus-4-8", "spec-driven-delivery", "even for single-task waves"]);
    expectHas(F, ["`Gate`", "gate-evidence-<branch slug>-<label>.txt", "runtime harness", "## Verification toolchain", "`gate:recheck`"]);
  });

  test("ship.workflow.js: result-file paths to pr-author, role files, CI loop bounds, reportable ship states", () => {
    const F = `${WORKFLOWS}/build-task-ship.workflow.js`;
    expect(nonEmpty(F)).toBe(true);
    expectHas(F, ["name: \"build-task-ship\"", "decodeArgs([\"SPEC_PATH\", \"PLAN_PATH\", \"IMPLEMENT_PATH\", \"REVIEW_PATH\", \"PR_BODY_PATH\", \"BRANCH_NAME\"], { BASE_BRANCH: \"main\", PLUGIN_ROOT: \"\" })", "must be an absolute path", "A.PLUGIN_ROOT.includes(\"${\")", "prAuthor: \"haiku\"", "shipper: \"haiku\"", "ciMonitor: \"haiku\"", "ciFixer: \"sonnet\"", "agentType: \"taskflow:pr-author\"", "agentType: \"taskflow:shipper\"", "agentType: \"taskflow:ci-monitor\"", "agentType: \"taskflow:ci-fixer\"", "Pipeline result files (faithful source of truth — Read both): implement result ", "(tasks, waves, per-task minor findings), review result ", "(size, level, review commits, summary)", "PR_BODY_PATH", "bodyPath: { type: \"string\" }", "required: [\"title\", \"bodyPath\"]", "mergeState: { enum: [\"clean\", \"rebased\", \"resolved\", \"unknown\"] }", "required: [\"status\"]", "bin/ship-pr.mjs", "created.mergeState", "...(created.detail ? { detail: created.detail } : {})", "mergeState?", "rerunId", "rerunTried", "const MAX_CI_MONITOR_ROUNDS = 6;", "const MAX_CI_FIX_ROUNDS = 2;", "with the Write tool", "label: \"pr-author:retry\"", "return { status: \"complete\", ship };"]);
    expectLacks(F, ["agent definition", "per your agent", "pipelineSummary", "SCRATCH_DIR", "if (SHIP)", "status: \"skipped\"", "stage: \"done\"", "classify", "PINNED_OPUS", "<<<BODY", "stage: \"Ship\"", "<<'EOF'", "WRITE_VIA_BASH_NOT_WRITE_EDIT", "NEVER the Write or Edit tool"]);
    // word boundary: a plain "prText.body" would match prText.bodyPath
    expect(read(F)).not.toMatch(/prText\.body\b/);
    // four role agents (pr-author, shipper, ci-monitor, ci-fixer), each dispatched through its agentType
    expect(countLines(F, "agentType: \"taskflow:")).toBe(4);
  });

  test("ship.md documents the ship script contract, mergeState and the stage's hard limits", () => {
    const F = `${BT_WF}/ship.md`;
    expect(nonEmpty(F)).toBe(true);
    expectHas(F, ["taskflow:build-task-", "args global is undefined", "const args = { … }", "stage: 'args'", "`SPEC_PATH`", "`PLAN_PATH`", "`IMPLEMENT_PATH`", "`REVIEW_PATH`", "`PR_BODY_PATH`", "`BRANCH_NAME`", "`BASE_BRANCH`", "`PLUGIN_ROOT`", "`ship`", "mergeState?", "ship-pr", "taskflow:pr-author", "taskflow:shipper", "taskflow:ci-monitor", "taskflow:ci-fixer", "## Contents", "## Preconditions"]);
    expect(read(F).toLowerCase()).toContain("never merges the pr/mr itself");
    expectLacks(F, ["claude-opus-4-8", "spec-driven-delivery", "`SHIP`", "`skipped`"]);
  });

  test("no delivery script keeps the classifier, the opus pin, the built-in Explore agent or the plan-derived review level", () => {
    for (const n of ["plan", "implement", "ship"]) {
      expectLacks(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["classifyPrompt", "CLASSIFY_SCHEMA", "label: \"classify\"", "agentType: \"Explore\"", "difficulty", "PINNED_OPUS", "tasks.length > 4"]);
    }
    const bt = ls(WORKFLOWS, ".workflow.js").filter((n) => n.startsWith("build-task-")).map((n) => `${WORKFLOWS}/${n}`);
    expect(sweep(bt, /classify|PINNED_OPUS|tasks.length > 4/)).toEqual([]);
  });

  test("build-task SKILL.md step 5 runs plan, implement and ship with the documented args, review-task as Review, and one error rule", () => {
    const F = `${SKILL}/SKILL.md`;
    expectHas(F, ["Skill(skill: \"taskflow:plan-task\", args: \"--size=<SIZE> <SPEC_PATH>\")", "A last line starting `plan-task:`", "the plan findings", "`findings` of plan-task's hand-over values", "{PLAN_PATH, IMPLEMENT_PATH, BRANCH_NAME, SCRATCH_DIR, GRAPHMIND_AVAILABLE, REPO_PATH}", "Skill(skill: \"taskflow:review-task\", args: \"--size=<SIZE> --spec=<SPEC_PATH> <BASE_BRANCH>\")", "routes every fix that would contradict the spec through `decide` itself", "unresolved findings and the spec decisions", "{\"size\": \"<SIZE>\", \"level\": \"<level>\", \"commits\": [", "{SPEC_PATH, PLAN_PATH, IMPLEMENT_PATH, REVIEW_PATH, PR_BODY_PATH, BRANCH_NAME, BASE_BRANCH, PLUGIN_ROOT, GRAPHMIND_AVAILABLE, REPO_PATH, JEV_AVAILABLE}", "PR/MR skipped at the user", "`SIZE` picks the designer model, the planner model and the review level.", "plannerModel", "never retry the merge", "half-implemented plan", "The one error rule for the script sub-steps"]);
    expectLacks(F, ["CLAUDE_PLUGIN_ROOT}/workflows", "Review error", "`S` or `M` → `high`", "taskflow:review-finder", "taskflow:review-verifier", "taskflow:fix-applier", "LEVEL, GRAPHMIND_AVAILABLE", "{SPEC_PATH, PLAN_PATH, SIZE, GRAPHMIND_AVAILABLE, REPO_PATH, JEV_AVAILABLE}", "Then check every commit"]);
    expect(countLines(F, "--spec=<SPEC_PATH>")).toBe(1);
    expectHas(F, ["verification gate"]);
    expect(countLines(F, "taskflow:spec-task") + countLines(F, "taskflow:plan-task")).toBeGreaterThanOrEqual(2);
  });

  test("explore scribe is the explore-scribe agent with the check-file lens report, a lens header/footer check and one retry; implement persist keeps the exact-size check", () => {
    const ex = `${WORKFLOWS}/build-task-design.workflow.js`;
    expectHas(ex, ["Retry: the file may already exist from an earlier attempt; Read it first, then overwrite it.", "{ ...scribeOpts, label: \"scribe:retry\" })", "const lensProblems = (w) =>", "missing lens header(s): ", "lens header(s) without footer: ", "differ from the expected lenses in count or order", "Do not write anything. Check ", "mcp__taskflow__check-file", "reserved for the memory recall"]);
    expectLacks(ex, ["TASKFLOW_MD_EOF", "NEVER the Write or Edit tool", "scribeRetryPrompt", "isIntactRetry", "printf", "w.bytes", "0.9"]);
    expectHas(`${AGENTS}/explore-scribe.md`, ["tools: [\"Read\", \"Write\", \"ToolSearch\", \"mcp__taskflow__check-file\"]", "with the Write tool", "Read the file back", "never what the prompt contained", "select:mcp__taskflow__check-file", "exactly as answered", "never re-check an answer by reading the file"]);
    expectHas(DESIGN_REF, ["with the Write tool", "`mcp__taskflow__check-file`"]);
    for (const n of ["design", "implement"]) expectLacks(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["printf", "retryPrompt"]);
    expectLacks(DESIGN_REF, ["heredoc"]);
    for (const n of ["implement"]) {
      const f = `${WORKFLOWS}/build-task-${n}.workflow.js`;
      expect(countLines(f, "w.bytes === expectedBytes || w.bytes === expectedBytes + 1")).toBe(1);
      expectLacks(f, ["0.9"]);
      expectLacks(`${BT_WF}/${n}.md`, ["heredoc"]);
      expectHas(`${BT_WF}/${n}.md`, ["with the Write tool", "a trailing newline"]);
    }
    for (const d of [WF_RULE, DESIGN_REF, `${BT_WF}/implement.md`]) expectLacks(d, ["that count plus one", "byte count is verified"]);
  });

  test("implement persist and ship's result-files check take check-file's answer as final, with the wc -c / test -s fallback", () => {
    const impl = `${WORKFLOWS}/build-task-implement.workflow.js`;
    expectHas(impl, ["select:mcp__taskflow__check-file", "call mcp__taskflow__check-file with path = ${path}", "exactly as answered", "never re-check an answer", "wc -c <", "as a separate command and return that number as bytes", "w.bytes === expectedBytes || w.bytes === expectedBytes + 1"]);
    const ship = `${WORKFLOWS}/build-task-ship.workflow.js`;
    expectHas(ship, ["select:mcp__taskflow__check-file", "call mcp__taskflow__check-file with that path", "exists true and bytes > 0", "an answer is final", "test -s", "with the Bash tool for that path instead", "label: \"result-files-check\""]);
    expectHas(`${BT_WF}/implement.md`, ["`mcp__taskflow__check-file`", "`wc -c`", "a tool answer is final"]);
    expectHas(`${BT_WF}/ship.md`, ["`mcp__taskflow__check-file`", "`test -s`", "a tool answer is final"]);
  });

  test("rule, developer notes and SKILL.md describe the Write-only write path", () => {
    expectHas(WF_RULE, ["writes with the Write tool to the absolute scratchpad path", "the one retry is the same Write call", "a trailing newline", "pr-author writes `PR_BODY_PATH` with Write, its retry too", "end with `BASH_SHAPE_HINT`"]);
    expectLacks(WF_RULE, ["TASKFLOW_JSON_EOF", "TASKFLOW_MD_EOF", "never the Write or Edit tool", "the heredoc's newline"]);
    expectHas(DEV_NOTES, ["Pipeline files live in the session scratchpad and are written with the Write tool", "(../development/wiki/pitfalls/worktree-and-auto-mode-sessions.md)"]);
    expectHas(`${SKILL}/SKILL.md`, ["Pipeline files are written with the Write tool", "Only when no scratchpad is provided, run `mktemp -d -t build-task-XXXXXX`"]);
    expectLacks(`${SKILL}/SKILL.md`, ["unsure dispatched workers can read", "!`"]);
  });

  test("build-task ships two usage references and no role-file directory; design.md, spec.md and plan.md live in design-task, spec-task and plan-task, review.md in review-task; the plugin keeps six workflows", () => {
    expect(existsSync(abs(`${SKILL}/roles`))).toBe(false);
    expect(ls(BT_WF, ".md")).toEqual(["implement.md", "ship.md"]);
    expect(ls(`${DESIGN_TASK}/workflows`, ".md")).toEqual(["design.md"]);
    expect(ls(`${SPEC_TASK}/workflows`, ".md")).toEqual(["spec.md"]);
    expect(ls(`${PLAN_TASK}/workflows`, ".md")).toEqual(["plan.md"]);
    expect(ls(`${REVIEW_TASK}/workflows`, ".md")).toEqual(["review.md"]);
    expect(ls(WORKFLOWS, ".workflow.js")).toHaveLength(6);
  });

  test("moved role files: ci-monitor is Bash-only by instruction, pr-author names the result files, planner stays English", () => {
    expectHas(`${AGENTS}/ci-monitor.md`, ["never Write, Edit or NotebookEdit, and never a Bash command that changes files or git state.", "tools: [\"Bash\", \"ToolSearch\", \"mcp__jev-api__request\"]", "the orchestrating workflow re-dispatches you"]);
    expectHas(`${AGENTS}/pr-author.md`, ["names the pipeline result files (implement result, review result) plus the spec and plan paths", "Match the repo's documentation language (README/existing PRs)."]);
    expectLacks(`${AGENTS}/pr-author.md`, ["structured pipeline", "Write that final message in English"]);
    expectHas(`${AGENTS}/planner.md`, ["Write the ENTIRE plan in English"]);
    for (const r of ["planner", "worktree-merger", "pr-author", "shipper", "ci-monitor", "ci-fixer"]) expectLacks(`${AGENTS}/${r}.md`, ["agent definition"]);
  });

  test("no spec-driven-delivery mention survives in the plugin or its developer notes", () => {
    expect(sweep(TREE, /spec-driven-delivery/)).toEqual([]);
  });

  test("dev notes and README describe the five build-task scripts, the role files and the size-driven choices", () => {
    expectHas(DEV_NOTES, ["build-task-plan.workflow.js", "build-task-implement.workflow.js", "build-task-ship.workflow.js", "implement-<slug>.json", "review-<slug>.json", "pr-body-<slug>.md", "agents/planner.md", "agents/shipper.md", "agents/worktree-merger.md", "carry a `tools` allowlist", "`--size=<SIZE>`", "`implement.md`, `ship.md`", "assets/skills/plan-task/workflows/plan.md", "assets/skills/spec-task/workflows/spec.md", "build-task-design.workflow.js", "assets/skills/design-task/workflows/design.md", "assets/skills/design-task/", "`taskflow:design-task`", "the design script and design-task's direct dispatch"]);
    expectHas(WF_RULE, ["plan.workflow.js", "`S → sonnet/medium`, `M → sonnet/high`, `L → opus/medium`, `XL → opus/high`", "`review-task`", "carries `NO_NARRATION`"]);
    expectHas(WF_RULE, ["build-task-design.workflow.js", "assets/skills/design-task/SKILL.md", "size agent"]);
    expectLacks(WF_RULE, ["build-task-explore", "has no inline prompt and no `NO_NARRATION` constant", "six `build-task-*.workflow.js`"]);
    expectLacks(DEV_NOTES, ["build-task-explore", "Six scripts"]);
    expectLacks(`${PLUGIN}/README.md`, ["build-task-explore", "six build-task"]);
    expectLacks(WF_RULE, ["CLASSIFY_SCHEMA", "simple → sonnet", "hardest", "agents/planner.md", "`LEVEL`", "changes-review", "build-task-review", "ponytailReview", "fix-applier", "review-finder"]);
    expectHas(`${PLUGIN}/README.md`, ["plan.workflow.js", "implement.workflow.js", "ship.workflow.js", "planner.md", "ci-fixer.md"]);
    expectLacks(`${PLUGIN}/README.md`, ["references/"]);
    expectHas(SPEC_REF, ["input of the plan script"]);
  });

  test("tool hints: scripts append graphmind/jev-api hints only when the skill detected the tool", () => {
    for (const n of ["design", "implement", "ship"]) expectHas(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["const gmHint = (purpose, project) =>", "GRAPHMIND_AVAILABLE=true requires a non-empty absolute REPO_PATH"]);
    for (const n of ["plan", "ship"]) expectHas(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["A.JEV_AVAILABLE === true", "mcp__jev-api__request"]);
    expectHas(`${SKILL}/SKILL.md`, ["JEV_AVAILABLE = ENV.jevApi === true"]);
  });
});

describe("removed review engine", () => {
  test("changes-audit, both review workflows, review.md and the three review agents are not shipped", () => {
    for (const p of [`${PLUGIN}/skills/changes-audit`, `${WORKFLOWS}/changes-review.workflow.js`, `${WORKFLOWS}/build-task-review.workflow.js`, `${BT_WF}/review.md`, `${AGENTS}/review-finder.md`, `${AGENTS}/review-verifier.md`, `${AGENTS}/fix-applier.md`]) {
      expect(existsSync(abs(p)), p).toBe(false);
    }
  });
});

describe("explore lens check documentation", () => {
  const WIKI = "development/wiki/plugins/taskflow/design/workflows.md";

  test("design.md documents the explore phases, the explore-scribe agent and the lens pairs, no size floor", () => {
    const F = DESIGN_REF;
    expectHas(F, ["`taskflow:explore-scribe`", "`## Lens: <name>`", "`_End of lens: <name>_`", "| `Scout`", "| `Explore`", "| `Scribe`", "never by re-running this script's Design stage", "`graphmind memory`", "with the Write tool", "(Read, Write, `ToolSearch` and `mcp__taskflow__check-file`)", "a tool answer is final"]);
    expectLacks(F, ["90%", "wc -c", "Recorded project knowledge", "No plugin agent dependency", "(and spec)"]);
  });

  test("developer notes and the workflow rule describe the explore-scribe agent and the ten agentType roles", () => {
    expectHas(DEV_NOTES, ["Ten of the plugin agents are build-task roles", "`explore-scribe`", "compares them with the expected lenses instead of a byte count", "the lens header/footer lines come from the script", "(`SKILL.md` step 5)", "a tool answer is final, `wc -c` / `test -s` run only when the tool has no schema or the call fails", "`explore-scribe` one of Read, Write, `ToolSearch` and `mcp__taskflow__check-file`, `spec-writer` one of Read and Write only"]);
    expectLacks(DEV_NOTES, ["in the explore, implement and review scripts", "(`SKILL.md` step 6)", "Eight of the plugin agents", "the other ten have one"]);
    expectHas(WF_RULE, ["Ten roles are dispatched through a plugin `agentType`", "ten build-task roles", "`taskflow:explore-scribe` (`tools: Read, Write, ToolSearch, mcp__taskflow__check-file`)", "written as the lens `graphmind memory` (omitted when empty", "reports the `bytes` that `mcp__taskflow__check-file` answers", "`exists && bytes > 0`", "A tool answer is final in all three checks"]);
    expectLacks(WF_RULE, ["MIN_WRITE_RATIO", "Recorded project knowledge", "memory recall, scribe, spec writer", "Eleven roles", "Thirteen roles"]);
  });

  test("the wiki gives the reasons for the lens check and for the spec after the intent confirmation", () => {
    expectHas(WIKI, ["`agent()` call has no tools option", "runs the spec once, as step 4, after the \"Yes\""]);
    expectLacks(WIKI, ["90%"]);
  });
});

describe("review-task wiki page", () => {
  const PAGE = "development/wiki/plugins/taskflow/design/review-task.md";

  test("the wiki records why review-task replaced the review engine and its size → level table", () => {
    expectHas(PAGE, ["# review-task", "`S` → `medium`, `M` → `high`, `L` → `xhigh`, `XL` → `max`", "never `max`", "`REVIEW_PATH`", "## Accepted losses"]);
    expectHas(PAGE, ["review-task-stages", "## get-environment", "## Not verified", "superseded", "(A) everything inline in SKILL.md", "coderabbit-usage.json"]);
    expectHas("development/wiki/plugins/taskflow/design/decide.md", ["review-task's own decision point"]);
    expectHas("development/wiki/log.md", ["## [2026-11-28] ingest | taskflow 3.4.0: review-task stage workflow and get-environment"]);
    expectHas("development/wiki/plugins/taskflow/index.md", ["(design/review-task.md)"]);
    expectHas("development/wiki/plugins/index.md", ["dispatch-task and review-task"]);
    expectLacks("development/wiki/plugins/taskflow/design/workflows.md", ["copies the review engine", "Lean (ponytail) review", "the 15 files"]);
  });

  test("the page records that code-review's sub-agents can detach HEAD and what 3.5.4 does about it; the log has the entry", () => {
    expectHas(PAGE, [
      "code-review's general-purpose sub-agents can detach HEAD during the Review stage",
      "git checkout -q --detach <target>",
      "Since 3.5.4 a HEAD detached at exactly the branch tip is re-attached",
      "Not run: the skill text (steps 8a, 9, 10a, 11, 12).",
      "before the run (and, since 3.5.4, stops or re-attaches when HEAD leaves the branch during it)",
    ]);
    expectHas("development/wiki/log.md", ["## [2026-11-28] ingest | taskflow 3.5.4: review-task re-attaches a tip-detached HEAD and stops on any other moved HEAD"]);
  });

  test("the page records the 3.5.2 decision, the evidence and the narrowed Agent-tool finding; the log has the entry", () => {
    expectHas(PAGE, [
      "## Decision (2026-11-28, taskflow 3.5.2; user decision after probes, not a user choice between listed alternatives)",
      "in every failure the fork called the job's `StructuredOutput` tool",
      "StructuredOutput",
      "the schema is the likely cause, not a proven one",
      "level `medium`",
      "level `max`",
      "3.5.2 checked live (2.1.332, 2026-11-28)",
    ]);
    expectLacks(PAGE, ["cause unknown", "unexplained", "1 in 5", "one in five", "2 in 8", "4 of 4"]);
    expectHas("development/wiki/log.md", ["## [2026-11-28] ingest | taskflow 3.5.2: code-review job answers as JSON text with one re-dispatch", "Source: build-task run, branch feature/fix-review-code-review-job."]);
  });

  test("the page records the 3.5.6 fixes and drops the two fixed open findings; decide, the tools fact and the log follow", () => {
    expectHas(PAGE, [
      "## Fixed in 3.5.6 (2026-11-29)",
      "answers `{jevApi, graphmind, ponytail, coderabbit, chisle}`",
      "reads `enabledPlugins` from the settings files, not the plugins loaded in the session",
      "`commitOf`, `/^[0-9a-f]{7,64} \\S/`",
      "ponytail-review skill not loaded in this session",
      "test-evidence-<branch slug>-task-<id>.txt",
      "- Live check of 3.5.6:",
    ]);
    expectLacks(PAGE, ["Candidate: drop the key, or detect the advisor another way.", "Candidate: tighten the fixer's output contract"]);
    expectHas("development/wiki/plugins/taskflow/design/decide.md", ["get-environment has an `advisor` key again since 3.7.0"]);
    expectHas("development/wiki/facts/mods-engine-tools.md", ["taskflow 3.5.6 dropped the key"]);
    expectHas("development/wiki/log.md", ["## [2026-11-29] ingest | taskflow 3.5.6: review commit check, ponytail skip, branch-keyed test evidence, get-environment without advisor"]);
  });

  test("the page records the 3.5.7 check-file fix and drops the explore-scribe open finding; design-task, workflows and the log follow", () => {
    expectHas(PAGE, ["## Fixed in 3.5.7 (2026-11-29)", "`mcp__taskflow__check-file`", "A tool answer is final", "used when the engine returns it", "file size unknown", "result-files check (`check-file`, `test -s` fallback)"]);
    expectLacks(PAGE, ["Candidate: give it `Grep`, or check the footers in the script instead of in the agent."]);
    expectHas("development/wiki/plugins/taskflow/design/design-task.md", ["fixed in 3.5.7"]);
    expectHas("development/wiki/plugins/taskflow/design/workflows.md", ["Since taskflow 3.5.7 the scribes take"]);
    expectHas("development/wiki/log.md", ["## [2026-11-29] ingest | taskflow 3.5.7: check-file tool replaces the scribes' read-back"]);
  });

  test("the page records the 3.5.8 ship-pr fix and drops the shipper's bash-vs-node open finding; migration and the log follow", () => {
    expectHas(PAGE, ["## Fixed in 3.5.8 (2026-11-29)", "ship-pr.mjs", "stub-tested only"]);
    expectLacks(PAGE, ["The shipper's mergeability call (live 2.1.332, installed taskflow 3.5.0)"]);
    expectHas("development/wiki/plugins/taskflow/notes/migration.md", ["## 3.5.8: ship-pr.mjs and the shared mergeable module", "ship-pr.mjs", "120 s timeout", "an empty or unresolved `PLUGIN_ROOT`"]);
    expectHas("development/wiki/log.md", ["## [2026-11-29] ingest | taskflow 3.5.8: ship-pr bin runs the shipper's push and PR/MR create-or-update", "120 s timeout per child process", "empty or unresolved PLUGIN_ROOT now blocks ship"]);
  });
});

describe("spec-task and plan-task documentation", () => {
  const PAGE = "development/wiki/plugins/taskflow/design/spec-and-plan-skills.md";

  test("README, developer notes, workflow rule and wiki describe the two internal skills", () => {
    expectHas(`${PLUGIN}/README.md`, ["| `spec-task`", "| `plan-task`", "spec-task/", "plan-task/", "implement.md  ship.md", "| `design-task`", "design-task/"]);
    expectLacks(`${PLUGIN}/README.md`, ["explore.md  design.md"]);
    expectHas(DEV_NOTES, ["assets/skills/spec-task/", "assets/skills/plan-task/", "(../development/wiki/plugins/taskflow/design/spec-and-plan-skills.md)", "`assets/skills/*/workflows/`", "`taskflow:spec-task`", "`taskflow:plan-task`"]);
    expectLacks(DEV_NOTES, ["`assets/skills/build-task/workflows/` must be added"]);
    expectHas(WF_RULE, ["`user_input_required`", "`rounds_exhausted`", "`assets/skills/plan-task/SKILL.md`", "## Resumable spec and plan scripts"]);
    expectHas(PAGE, ["# spec-task and plan-task", "## Decision (2026-11-28, user-approved spec)", "## Not verified", "build-task-spec"]);
    expectHas("development/wiki/plugins/taskflow/index.md", ["(design/spec-and-plan-skills.md)"]);
    expectHas("development/wiki/plugins/taskflow/design/decide.md", ["spec-task and plan-task"]);
    expectHas("development/wiki/log.md", ["## [2026-11-28] ingest | spec-task and plan-task skills"]);
  });
});

describe("design-task wiki page", () => {
  const PAGE = "development/wiki/plugins/taskflow/design/design-task.md";

  test("the wiki records why design-task exists, its routing, the rejected alternatives and the open points", () => {
    expectHas(PAGE, ["# design-task", "## Decision (2026-11-28, user-approved spec)", "## Rejected", "## Accepted losses", "## Not verified", "USER DECISION", "build-task-design", "`blocked`", "subagent_type"]);
    expectHas("development/wiki/plugins/taskflow/index.md", ["(design/design-task.md)"]);
    expectHas("development/wiki/plugins/index.md", ["design-task", "dispatch-task and review-task"]);
    expectHas("development/wiki/log.md", ["## [2026-11-28] ingest | design-task skill"]);
    expectHas("development/wiki/plugins/taskflow/design/workflows.md", ["design-task's `design.md`", "runs the spec once, as step 4, after the \"Yes\""]);
  });
});

describe("review-task stage script", () => {
  const F = `${WORKFLOWS}/review-task-stages.workflow.js`;
  const REF = `${REVIEW_TASK}/workflows/review.md`;
  /** The head of every prompt definition; each is followed by `${NO_NARRATION}`. */
  const PROMPTS = ["simplifyPrompt = () =>", "codeReviewPrompt = () =>", "ponytailPrompt = () =>", "chislePrompt = () =>", "coderabbitPrompt = () =>", "organizePrompt = (raw) =>", "specCheckPrompt = (batch, simplifyCommit) =>", "fixerPrompt = (findings) =>", "rereviewPrompt = (findings, pre) =>"];

  test("parses as an async function body; meta, args guards, MODELS aliases, the four phases and the jobs", () => {
    expect(nonEmpty(F)).toBe(true);
    expect(() => parsesAsAsyncBody(read(F))).not.toThrow();
    expectHas(F, ["export const meta = {", "name: \"review-task-stages\"", "function decodeArgs", "args global is ", "decodeArgs([\"MODE\", \"BASE\", \"BRANCH\", \"LEVEL\", \"ENV\", \"REPO_PATH\"], { SPEC_PATH: \"\", FINDINGS: [] })", "stage: \"args\"", NO_NARRATION_CONST, "simplifier: \"sonnet\"", "codeReviewer: \"opus\"", "ponytail: \"sonnet\"", "chisle: \"sonnet\"", "chisle:chisle-review", "coderabbitReviewer: \"haiku\"", "organizer: \"opus\"", "specChecker: \"sonnet\"", "fixer: \"sonnet\"", "rereviewer: \"opus\"", "parallel(", "MODE", "\"simplify\"", "\"code-review\"", "ponytail:ponytail-review", "coderabbit review --agent --committed --base", "agentType: \"taskflow:branch-reviewer\"", "phase(\"Simplify\")", "phase(\"Review\")", "phase(\"Organize\")", "phase(\"Fix\")", "Simplify branch changes", "Apply review fixes", "const MAX_FIX_ROUNDS = 2;", "const SPEC_BATCH = 8;", "report findings only; apply no fix, spend no CodeRabbit credits", "severity: { enum: [\"critical\", \"major\", \"minor\", \"trivial\"] }", "verdict: { enum: [\"fix\", \"dismiss\"] }", "a review job modified the working tree: ", "spec check failed", "simplifySpecConflict", "specFindings", "status: \"complete\""]);
    for (const p of PROMPTS) expect(followedBy(p, "`${NO_NARRATION}", F), p).toBe(true);
    // the only plugin agentType is branch-reviewer: every taskflow:<name> in a workflow needs an agents/<name>.md
    expect([...new Set([...read(F).matchAll(/taskflow:([a-z-]+)/g)].map((m) => m[1]))]).toEqual(["branch-reviewer"]);
    expectLacks(F, ["--fix", "--use-credits", "ponytailReview", "Date.now()", "Math.random()", "new Date()", "scriptPath", "git reset", "git stash"]);
    expect(read(F)).not.toMatch(/^import /m);
    expect(read(F)).not.toMatch(/model: "(?!haiku|sonnet|opus)/);
    expectEnglishComments(F);
  });

  test("the committing jobs are not retried and a failed simplify commit's dirty paths do not abort the run", () => {
    expectHas(F, ["async function run(prompt, opts, retry = true)", "MODELS.simplifier }, false)", "MODELS.fixer }, false)", "let simplifyDirty = [];", "simplifyDirty = Array.isArray(simplify.dirty)", "${JSON.stringify(simplifyDirty)}", "dirty: { type: \"array\""]);
    expectHas(`${REVIEW_TASK}/SKILL.md`, ["`git revert --abort`", "allowed-tools: [\"Read\", "]);
  });

  test("the branch guard: organize reports branch, head and tip, the fixer re-attaches before any edit, git switch stays in the fixer prompt", () => {
    expectHas(F, [
      "required: [\"treeClean\", \"branch\", \"head\", \"tip\", \"paths\", \"findings\"]",
      "required: [\"pre\", \"commit\", \"branch\", \"applied\", \"skipped\", \"error\"]",
      "function organizeBranchError(r, branch) {",
      "const lossless = r.branch === \"\" && r.head !== \"\" && r.head === r.tip;",
      "organizeBranchError(r, BRANCH)",
      "fx.branch !== BRANCH",
      "git switch ${BRANCH}",
      "never with \\`-f\\`",
      "This check comes before any edit",
    ]);
    const src = read(F);
    const fn = src.indexOf("function organizeBranchError");
    const org = src.indexOf("async function organize(");
    const call = src.indexOf("organizeBranchError(r, BRANCH)");
    expect(fn).toBeGreaterThan(-1);
    expect(fn).toBeLessThan(org);
    expect(call).toBeGreaterThan(org);
    // a dirty tree is reported with its paths first: the organize job may stop before it reads branch/head/tip
    expect(call).toBeGreaterThan(src.indexOf("if (!r.treeClean)", org));
    // `git switch`: once in the header exception comment, twice in the fixer prompt, nowhere else
    expect(src.match(/git switch/g)).toHaveLength(3);
    expect(src.slice(0, src.indexOf("export const meta")).match(/git switch/g)).toHaveLength(1);
    expect(src.slice(src.indexOf("const fixerPrompt"), src.indexOf("const rereviewPrompt")).match(/git switch/g)).toHaveLength(2);
    expectLacks(F, ["git checkout", "git reset", "git stash"]);
  });

  test("the code-review job runs without a schema, is parsed fail-closed and is dispatched once more unless the first answer is a parsed ok", () => {
    expectHas(F, [
      "function parseReview(text)",
      "const codeReviewOpts = (label) => ({ label, phase: \"Review\", agentType: \"taskflow:branch-reviewer\", model: MODELS.codeReviewer });",
      "async function codeReview(prompt)",
      "[\"code-review\", \"code-review:retry\"]",
      "if (r && r.status === \"ok\") return r;",
      "seen = r || seen;",
      "no parsable report after one retry",
      "j.source === \"code-review\" ? codeReview(j.prompt)",
      "Final message: ONE JSON object and nothing else",
    ]);
    // the completion-only rule sits in the simplify, ponytail, chisle and code-review prompts
    expect([...read(F).matchAll(/Skill execution completed/g)].length).toBeGreaterThanOrEqual(4);
    // the job's call carries no schema: only codeReviewOpts builds its options
    expect(read(F)).not.toMatch(/codeReviewOpts[^\n]*schema/);
  });

  test("parseReview and codeReview behave: fenced and plain ok, fail-closed parse, one re-dispatch, no schema", async () => {
    const src = read(F);
    const body = src.slice(src.indexOf("function parseReview"), src.indexOf("const unresolvedOf"));
    expect(body).not.toContain("schema");
    const load = (answers: unknown[]) => {
      const calls: unknown[] = [];
      const agent = async (_p: string, o: unknown) => {
        calls.push(o);
        return answers.shift();
      };
      const fns = runInNewContext(`${body}; ({ parseReview, codeReview })`, { agent, MODELS: { codeReviewer: "opus" } }) as {
        parseReview: (t: unknown) => { status: string; reason: string; findings: unknown[] } | null;
        codeReview: (p: string) => Promise<{ status: string; reason: string; findings: unknown[] }>;
      };
      return { ...fns, calls };
    };
    const f = { file: "a.ts", line: 3, title: "t", detail: "d", fix: "x" };
    const ok = JSON.stringify({ status: "ok", reason: "", findings: [f] });
    const failed = JSON.stringify({ status: "failed", reason: "boom", findings: [] });
    const { parseReview } = load([]);
    expect(parseReview(ok)?.findings).toHaveLength(1);
    expect(parseReview("```json\n" + ok + "\n```")?.status).toBe("ok");
    expect(parseReview("Skill execution completed")).toBeNull();
    expect(parseReview(JSON.stringify({ status: "ok", findings: [{ ...f, line: "3" }] }))).toBeNull();
    expect(parseReview(JSON.stringify({ status: "ok", findings: ["a string"] }))).toBeNull();
    const a = load([ok]);
    expect((await a.codeReview("p")).status).toBe("ok");
    expect(a.calls).toHaveLength(1);
    const b = load([failed, "garbage"]);
    const rb = await b.codeReview("p");
    expect(rb.status).toBe("failed");
    expect(rb.reason).toBe("boom");
    expect(b.calls).toHaveLength(2);
    const c = load(["garbage", ok]);
    expect((await c.codeReview("p")).findings).toHaveLength(1);
    const d = load(["x", "y"]);
    expect((await d.codeReview("p")).reason).toBe("no parsable report after one retry");
  });

  test("organizeBranchError: on the branch and detached at the tip go on; another branch and another commit stop; empty values never match", () => {
    const src = read(F);
    const body = src.slice(src.indexOf("function organizeBranchError"), src.indexOf("// Dedupe + severity"));
    const { organizeBranchError } = runInNewContext(`${body}; ({ organizeBranchError })`, {}) as {
      organizeBranchError: (r: { branch: string; head: string; tip: string }, branch: string) => string;
    };
    const B = "feature/x";
    // on the branch (also with head != tip: the fixer's commits are not this function's concern)
    expect(organizeBranchError({ branch: B, head: "a1", tip: "a1" }, B)).toBe("");
    expect(organizeBranchError({ branch: B, head: "b2", tip: "a1" }, B)).toBe("");
    // detached at exactly the tip: the one lossless state
    expect(organizeBranchError({ branch: "", head: "a1", tip: "a1" }, B)).toBe("");
    // another branch
    const other = organizeBranchError({ branch: "other", head: "a1", tip: "a1" }, B);
    expect(other).toContain(B);
    expect(other).toContain("other");
    // detached at another commit
    const away = organizeBranchError({ branch: "", head: "b2", tip: "a1" }, B);
    expect(away).toContain(B);
    expect(away).toContain("b2");
    // a failed rev-parse yields empty strings, which never count as a match
    expect(organizeBranchError({ branch: "", head: "", tip: "" }, B)).not.toBe("");
    expect(organizeBranchError({ branch: "", head: "a1", tip: "" }, B)).not.toBe("");
  });

  test("commitOf and simplifyOf: only a trimmed <hash> <subject> counts as a commit; committed without one is failed", () => {
    const src = read(F);
    expect(src.indexOf("const COMMIT_RE")).toBeGreaterThan(src.indexOf("const unresolvedOf"));
    expect(src.indexOf("const counts =")).toBeGreaterThan(src.indexOf("const COMMIT_RE"));
    const body = src.slice(src.indexOf("const COMMIT_RE"), src.indexOf("const counts ="));
    type Simplify = { status: string; commit: string; summary: string; error: string; unverified?: boolean };
    const fns = runInNewContext(`${body}; ({ commitOf, simplifyOf })`, {}) as {
      commitOf: (v: unknown) => { kind: string; commit: string };
      simplifyOf: (s: Simplify) => Simplify;
    };
    // copied into this realm, so toEqual compares plain objects
    const commitOf = (v: unknown) => ({ ...fns.commitOf(v) });
    const simplifyOf = (s: Simplify) => ({ ...fns.simplifyOf(s) });
    // the two-character string "" and the word placeholder: both seen live from a fixer
    expect(commitOf("\"\"")).toEqual({ kind: "bad", commit: "" });
    expect(commitOf("placeholder")).toEqual({ kind: "bad", commit: "" });
    for (const v of ["", "  ", undefined]) expect(commitOf(v)).toEqual({ kind: "none", commit: "" });
    expect(commitOf("abc1234 subject")).toEqual({ kind: "ok", commit: "abc1234 subject" });
    expect(commitOf(" abc1234 Fix x \n")).toEqual({ kind: "ok", commit: "abc1234 Fix x" });
    // 6 hex digits, uppercase hex, no subject
    for (const v of ["abc123 short", "ABC1234 upper", "abc1234"]) expect(commitOf(v).kind).toBe("bad");
    const h40 = "a".repeat(40);
    expect(commitOf(`${h40} subject`).kind).toBe("ok");
    expect(commitOf(`${"a".repeat(65)} subject`).kind).toBe("bad");
    expect(commitOf(`${"a".repeat(64)} subject`).kind).toBe("ok");
    expect(commitOf("abc123 short").kind).toBe("bad");
    const base = { summary: "s", error: "" };
    const bad = simplifyOf({ status: "committed", commit: "placeholder", ...base });
    expect(bad.status).toBe("failed");
    expect(bad.commit).toBe("");
    expect(bad.unverified).toBe(true);
    expect(bad.error).toContain("it may have committed");
    expect(simplifyOf({ status: "committed", commit: "", ...base }).status).toBe("failed");
    const good = "abc1234 Simplify branch changes";
    expect(simplifyOf({ status: "committed", commit: good, ...base })).toEqual({ status: "committed", commit: good, ...base });
    expect(simplifyOf({ status: "failed", commit: good, summary: "s", error: "boom" }).commit).toBe(good);
    expect(simplifyOf({ status: "unchanged", commit: "placeholder", ...base })).toEqual({ status: "unchanged", commit: "", ...base });
    expect(simplifyOf({ status: "unchanged", commit: good, ...base })).toEqual({ status: "unchanged", commit: "", unverified: true, ...base });
    expect(simplifyOf({ status: "failed", commit: "placeholder", ...base }).unverified).toBe(true);
  });

  test("the fix stage lists only checked commits and never writes off a malformed report as nothing committed; the ponytail job skips an unloaded skill", () => {
    expectHas(F, [
      "const COMMIT_RE = /^[0-9a-f]{7,64} \\S/;",
      "const PRE_RE = /^[0-9a-f]{7,64}$/;",
      "const c = commitOf(fx.commit);",
      "if (c.kind === \"ok\") commits.push(c.commit);",
      "(c.kind !== \"ok\" && !recheck) || !preOk",
      "the fixer reported no valid pre commit",
      "simplify commit unverifiable (it may have committed: check git log)",
      "unverified: true, error: \"the simplify job returned no result (it may have committed: check git log)\"",
      "PRE_RE.test(fx.pre.trim())",
      "the fixer reported no valid commit (it may have committed: check git log)",
      "the fixer committed nothing",
      "s != null ? simplifyOf(s) :",
      "the simplify job reported committed without a valid commit (it may have committed: check git log)",
      "\"ponytail-review skill not loaded in this session\"",
      "\"chisle-review skill not loaded in this session\"",
      "\"Unknown skill\"",
    ]);
    expectLacks(F, ["if (fx.commit)", "!fx.commit"]);
    expectHas(REF, [
      "`ponytail-review` (`ENV.ponytail`; the skill not loaded in the session is `skipped`)",
      "`chisle-review` (`ENV.chisle`; the skill not loaded in the session is `skipped`)",
      "A non-empty fixer commit report that is not `<hash> <subject>` is never listed; with a hash `pre` the rereview judges the round, else its findings stay unresolved.",
      "`committed` without a valid `<hash> <subject>` commit is reported `failed`.",
      "including jobs `skipped` as not available or not loaded",
    ]);
  });

  test("the chisle-review job mirrors the ponytail job: model, prompt, order after ponytail and before coderabbit, skipped entry, code-review first", () => {
    expectHas(F, [
      "chisle: \"sonnet\", // runs the chisle-review skill, findings only",
      "Skill(skill: \"chisle:chisle-review\", args: \"the changes of git diff ${BASE}...HEAD\")",
      "gmHint(\"to check the changed code's callers and existing helpers\")",
      "You run the review job \"chisle-review\" on branch ${BRANCH} (base ${BASE}) in ${REPO_PATH}.",
      "Collect every finding it reports (its report lists one finding per line; map each to the fields below)",
      "...(flag(\"chisle\") ? [{ source: \"chisle-review\", model: MODELS.chisle, prompt: chislePrompt() }] : []),",
      "if (!flag(\"chisle\")) reviews.push({ source: \"chisle-review\", status: \"skipped\", reason: \"not available (get-environment)\", count: 0 });",
      "ENV       — the get-environment object { jevApi, graphmind, ponytail, coderabbit, chisle }",
      "Read-only jobs in parallel: code-review always, ponytail-review, chisle-review and CodeRabbit when available",
    ]);
    const src = read(F);
    const jobs = src.slice(src.indexOf("const jobs = ["), src.indexOf("const outs = await parallel(jobs"));
    const at = (s: string): number => jobs.indexOf(`source: "${s}"`);
    expect(at("code-review")).toBeGreaterThan(-1);
    expect(at("code-review")).toBeLessThan(at("ponytail-review"));
    expect(at("ponytail-review")).toBeLessThan(at("chisle-review"));
    expect(at("chisle-review")).toBeLessThan(at("coderabbit"));
    const skip = (s: string): number => src.indexOf(`if (!flag("${s}")) reviews.push(`);
    expect(skip("ponytail")).toBeLessThan(skip("chisle"));
    expect(skip("chisle")).toBeLessThan(skip("coderabbit"));
    const prompt = src.slice(src.indexOf("const chislePrompt = () =>"), src.indexOf("const coderabbitPrompt = () =>"));
    expect(prompt).toContain("Skill execution completed");
    expect(prompt).toContain("\"chisle-review skill not loaded in this session\"");
    expect(prompt).toContain("${READ_ONLY}");
    expectHas(REF, ["The simplify, ponytail and chisle jobs count a skill", "simplifier, ponytail and chisle jobs, spec checker and"]);
  });

  test("review.md documents the script contract", () => {
    expect(nonEmpty(REF)).toBe(true);
    expectHas(REF, ["taskflow:review-task-stages", "args global is undefined", "const args = { … }", "stage: 'args'", "`MODE`", "`BASE`", "`BRANCH`", "`LEVEL`", "`SPEC_PATH`", "`ENV`", "`REPO_PATH`", "`FINDINGS`", "`specFindings`", "`simplifySpecConflict`", "`unresolved`", "taskflow:branch-reviewer", "## Invocation", "## Parameters", "## Result (exit contract)"]);
    expectLacks(REF, ["--fix", "--use-credits", "ponytailReview"]);
  });

  test("review.md and CLAUDE.md document the branch guard", () => {
    expectHas(REF, [
      "reports the branch and the HEAD and `BRANCH` commits",
      "a detached HEAD away from the `BRANCH` tip stops the run",
      "re-attaches HEAD only when it is detached at the `BRANCH` tip",
      "edits and commits nothing when HEAD is not on `BRANCH`",
      "HEAD is no longer on `BRANCH` and not detached at its tip",
      "one exception: `git switch BRANCH` when HEAD is detached at the `BRANCH` tip, fixer only",
      "re-attached with `git switch BRANCH` by the fixer and by the skill's re-attach steps (8a, 10a) after each workflow return",
      "any other moved HEAD is reported, not repaired",
      "the final check (step 11) refuses to commit off the branch",
    ]);
    expectHas(DEV_NOTES, ["Refuses a detached HEAD and the base branch; commits nothing once HEAD has left the work branch (it re-attaches only a HEAD detached at the branch tip, with git switch); never pushes."]);
  });

  test("the docs describe the schema-less code-review job with its one re-dispatch", () => {
    expectHas(`${REVIEW_TASK}/workflows/review.md`, ["one re-dispatch", "returned no parsable report after its one re-dispatch", "without a schema"]);
    expectHas(DEV_NOTES, ["no schema; answers one JSON object, parsed fail-closed, one re-dispatch unless the first answer is a parsed ok"]);
    expectHas(WF_RULE, ["`parseReview`"]);
  });

  test("package.json lists both new files under pluginBuild.assets", () => {
    const assets = JSON.parse(read("taskflow/package.json")).pluginBuild.assets as string[];
    expect(assets).toContain("workflows/review-task-stages.workflow.js");
    expect(assets).toContain("skills/review-task/workflows/review.md");
  });
});

describe("review-task stage workflow and get-environment documentation", () => {
  test("README documents the stage workflow, --spec and the get-environment tool without a permission check", () => {
    expectHas(`${PLUGIN}/README.md`, ["review-task-stages.workflow.js", "--spec=<path>", "`mcp__taskflow__get-environment`", "it answers before Claude Code's permission check: there is no permission prompt and `ask` rules do not apply", "A `permissions.deny` rule for `mcp__taskflow__get-environment` removes it", "workflows/review.md", "## Tools"]);
    expectLacks(`${PLUGIN}/README.md`, ["--fix", "--use-credits", "ponytailReview", "review fixes that reverse the spec here"]);
  });

  test("README documents the check-file tool: metadata only, stat size when the engine returns it, no permission check, deny opt-out", () => {
    expectHas(`${PLUGIN}/README.md`, ["`mcp__taskflow__check-file`", "`{exists, bytes, lensHeaders, lensFooters}`", "It answers existence, size and the lens names taken from the file's text, for any absolute path", "The file is read only for `lenses: true`", "the call is refused instead of reading", "`Read` deny rules do not apply to it", "it answers before Claude Code's permission check: there is no permission prompt and `ask` rules do not apply", "A `permissions.deny` rule for `mcp__taskflow__check-file` removes it"]);
  });

  test("CLAUDE.md names the three tools, the helper files, the stage script and the six workflow scripts", () => {
    expectHas(DEV_NOTES, ["tools `size-task`, `get-environment` and `check-file`", "pure helpers in `size.ts`, `environment.ts` and `check-file.ts`", "Five of the six scripts in `assets/workflows/`", "review-task-stages.workflow.js", "`taskflow:review-task-stages`", "assets/skills/review-task/workflows/review.md", "with `--spec=<SPEC_PATH>`"]);
    expectLacks(DEV_NOTES, ["SKILL.md only (no workflow script)", "ponytailReview"]);
  });

  test("the workflow rule covers the stage script's models and the ENV arg", () => {
    expectHas(WF_RULE, ["review-task-stages.workflow.js", "`get-environment`", "passes it as `ENV`", "`taskflow:branch-reviewer`", "every fixed role in a build-task script's `MODELS`"]);
  });
});

describe("jev-api hints: planner (taskflow 3.5.9)", () => {
  const F = `${WORKFLOWS}/build-task-plan.workflow.js`;

  test("the planner hint is a choice question over trivial/standard/complex, read at probabilities[choice] >= 0.5", () => {
    expectHas(F, ["\"type\": \"choice\"", "probabilities[choice] >= 0.5", "not measured for complexity", "\"trivial\": \"one small mechanical edit in one place", "pick the larger one", "never use it"]);
    expectLacks(F, ["\"type\": \"score\"", "confidence >= 0.6", "difficulty", "classifyPrompt", "PINNED_OPUS", "tasks.length > 4"]);
  });

  test("plan.md documents the choice question and the 0.5 bar", () => {
    expectHas(PLAN_REF, ["probabilities[choice] >= 0.5", "not measured for complexity"]);
    expectLacks(PLAN_REF, ["confidence >= 0.6", "`score` question"]);
  });
});

describe("jev-api hints: CI (taskflow 3.5.9)", () => {
  const F = `${WORKFLOWS}/build-task-ship.workflow.js`;

  test("one jev hint, for ci-monitor only: two options, probabilities[choice], the fields set only from jev-api's answer", () => {
    expectHas(F, [
      "cause: { enum: [\"flaky-infra\", \"code-caused\"] }",
      "causeProbability: { type: \"number\" }",
      "required: [\"name\"]",
      "const RERUN_MIN_PROBABILITY = 0.7;",
      "function rerunSignal",
      "NOT calibrated",
      "A rerun was ALREADY tried",
      "probabilities[choice]",
      "never from your own judgment",
      "\"flaky-infra\": \"transient or infrastructure failure, a rerun may pass\"",
      "\"code-caused\": \"the branch's change breaks it\"",
      "const MAX_CI_MONITOR_ROUNDS = 6;",
      "const MAX_CI_FIX_ROUNDS = 2;",
      "ciFixer: \"sonnet\"",
    ]);
    expectLacks(F, ["base-broken", "confidence >= 0.6", "jevAsk", "jevHintMonitor", "jevHintFixer"]);
    // the definition and the ci-monitor use, nothing else (the ci-fixer prompt carries no jev hint)
    expect(read(F).split("jevHint").length - 1).toBe(2);
    expect(countLines(F, "agentType: \"taskflow:")).toBe(4);
  });

  test("rerunSignal: a rerun is preferred only when none was tried and every failed job is flaky-infra at a numeric probability from 0.7 to 1", () => {
    const src = read(F);
    const start = src.indexOf("const RERUN_MIN_PROBABILITY");
    const end = src.indexOf("const MODELS");
    expect(start).toBeGreaterThan(src.indexOf("const gmHint"));
    expect(end).toBeGreaterThan(start);
    const body = src.slice(start, end);
    // pure: the slice dispatches nothing
    expect(body).not.toContain("agent(");
    const fns = runInNewContext(`${body}; ({ rerunSignal })`, {}) as { rerunSignal: (jobs: unknown, tried: unknown) => boolean };
    // wrapped, so toBe compares booleans of this realm
    const signal = (jobs: unknown, tried: unknown): boolean => Boolean(fns.rerunSignal(jobs, tried));
    const job = (cause: unknown, causeProbability: unknown) => ({ name: "j", cause, causeProbability });
    const flaky = (p: unknown) => job("flaky-infra", p);
    const cases: Array<[string, unknown, unknown, boolean]> = [
      ["exactly the bar 0.7", [flaky(0.7)], false, true],
      ["just below the bar 0.69", [flaky(0.69)], false, false],
      ["just above the bar 0.71", [flaky(0.71)], false, true],
      ["the top of the range 1", [flaky(1)], false, true],
      ["zero", [flaky(0)], false, false],
      ["two jobs, both above the bar", [flaky(0.9), flaky(0.8)], false, true],
      ["mixed: one flaky 0.9, one code-caused 0.9", [flaky(0.9), job("code-caused", 0.9)], false, false],
      ["one flaky job above the bar and one below it", [flaky(0.9), flaky(0.5)], false, false],
      ["a job without cause", [{ name: "j", causeProbability: 0.9 }], false, false],
      ["a job with cause but no causeProbability", [{ name: "j", cause: "flaky-infra" }], false, false],
      ["a null job in the list", [null], false, false],
      ["rerunTried true with a qualifying list", [flaky(0.9)], true, false],
      ["out of range 1.5", [flaky(1.5)], false, false],
      ["out of range -0.1", [flaky(-0.1)], false, false],
      ["NaN", [flaky(Number.NaN)], false, false],
      ["Infinity", [flaky(Number.POSITIVE_INFINITY)], false, false],
      ["a string probability", [flaky("0.9")], false, false],
      ["an empty list", [], false, false],
      ["undefined", undefined, false, false],
      ["null", null, false, false],
    ];
    for (const [label, jobs, tried, want] of cases) expect(signal(jobs, tried), label).toBe(want);
  });
});

describe("jev-api hints: agents and ship usage doc (taskflow 3.5.9)", () => {
  test("ci-monitor.md records cause and causeProbability only from jev-api's answer and carries no number", () => {
    const F = `${AGENTS}/ci-monitor.md`;
    expectHas(F, ["causeProbability", "never from your own judgment", "failedJobs [{name, reason, logExcerpt, rerunId, cause?, causeProbability?}]", "the orchestrating workflow re-dispatches you", "tools: [\"Bash\", \"ToolSearch\", \"mcp__jev-api__request\"]"]);
    expectLacks(F, ["0.7"]);
  });

  test("ci-fixer.md treats cause and causeProbability as advisory, keeps the rerun-already-tried stop and carries no number", () => {
    const F = `${AGENTS}/ci-fixer.md`;
    expectHas(F, ["causeProbability", "advisory", "rerun was already tried", "plainly shows an error in the branch's code"]);
    expectLacks(F, ["0.7"]);
  });

  test("ship.md documents the monitor-only hint, the new failedJobs fields and the script-built rerun hint", () => {
    const F = `${BT_WF}/ship.md`;
    expectHas(F, ["causeProbability", "rerunSignal", "flaky-infra or code-caused"]);
    expectLacks(F, ["confidence >= 0.6", "the ci-monitor and ci-fixer get a hint to use jev-api"]);
  });
});

describe("jev-api hints: wiki and developer notes (taskflow 3.5.9)", () => {
  test("the jev-hints page states both thresholds as uncalibrated, records the two samples as samples and no live check", () => {
    const PAGE = "development/wiki/plugins/taskflow/design/jev-hints.md";
    expect(read(PAGE).startsWith("# jev-api hints: ")).toBe(true);
    expectHas(PAGE, ["not measured; reuses the size step's threshold", "not calibrated", "not a calibration", "0.9727059699581353", "0.904", "rerunSignal", "RERUN_MIN_PROBABILITY", "(measured 2026-11-29)", "## Not verified"]);
  });

  test("the taskflow wiki index, the log, the size-calibration caveat and CLAUDE.md point at the page", () => {
    expectHas("development/wiki/plugins/taskflow/index.md", ["(design/jev-hints.md)"]);
    expectHas("development/wiki/log.md", ["## [2026-11-29] ingest | taskflow 3.5.9: jev-api hints read choice probabilities; CI cause becomes an advisory rerun signal", "Source: Claude Code 2.1.332, taskflow 3.5.9, branch feature/taskflow-jev-hints."]);
    expectHas("development/wiki/plugins/taskflow/design/size-calibration.md", ["jev-hints.md", "since taskflow 3.5.9"]);
    expectLacks("development/wiki/plugins/taskflow/design/size-calibration.md", ["still use `confidence >= 0.6`"]);
    expectHas(DEV_NOTES, ["(../development/wiki/plugins/taskflow/design/jev-hints.md)", "advisory rerun sentence", "planner (task complexity via a `choice` question read at `probabilities[choice] >= 0.5`)"]);
    expectLacks(DEV_NOTES, ["task complexity via a `score` question"]);
  });
});

/** The agent sources the LSP change is made in (the build copies them byte for byte into `plugin/agents`). */
const LSP_AGENTS_DIR = "taskflow/assets/agents";
/** The four graphmind tools every LSP agent's `tools` line lists after `"LSP"`. */
const LSP_GRAPHMIND = "\"mcp__graphmind__gm_search\", \"mcp__graphmind__gm_outline\", \"mcp__graphmind__gm_fn\", \"mcp__graphmind__gm_deps\"";
/** The four code-reading agents that get LSP, each with its exact `tools` frontmatter line. */
const LSP_AGENT_ROWS: [string, string][] = [
  ["designer", `tools: ["Read", "Write", "Grep", "Glob", "ToolSearch", "LSP", ${LSP_GRAPHMIND}]`],
  ["design-reviewer", `tools: ["Read", "Grep", "Glob", "Bash", "ToolSearch", "LSP", ${LSP_GRAPHMIND}]`],
  ["planner", `tools: ["Read", "Write", "Grep", "Glob", "ToolSearch", "LSP", ${LSP_GRAPHMIND}, "mcp__jev-api__request"]`],
  ["branch-reviewer", `tools: ["Read", "Grep", "Glob", "Bash", "Skill", "ToolSearch", "LSP", ${LSP_GRAPHMIND}]`],
];
/** The static LSP hint paragraph, byte-identical in the four agent bodies. */
const LSP_HINT = "When the LSP tool is available (`ToolSearch(query: \"select:LSP\")` returns its schema) and a language server covers the file, prefer it for go-to-definition, find-references and hover types over broad Grep; fall back to Grep/Read when it errors or returns nothing.";
/** The no-narration paragraph (with the English final-message sentence) the hint must directly follow. */
const LSP_NO_NARRATION = "No narrative text between tool calls — call tools silently and speak only in\nyour final message (the report or structured output).\nWrite that final message in English, whatever the language of the task or its inputs; commit messages are not covered.";

describe("LSP for the four code-reading agents (taskflow 3.5.10)", () => {
  for (const [name, toolsLine] of LSP_AGENT_ROWS) {
    test(`${name}: "LSP" follows "ToolSearch" in the tools line and the hint sentence is present`, () => {
      expectHas(`${LSP_AGENTS_DIR}/${name}.md`, [toolsLine, "\"ToolSearch\", \"LSP\"", "prefer it for go-to-definition, find-references and hover types over broad Grep; fall back to Grep/Read when it errors or returns nothing"]);
    });
  }

  test("the hint paragraph is byte-identical in the four agents, directly follows the no-narration paragraph, and only these four files name LSP", () => {
    for (const [name] of LSP_AGENT_ROWS) {
      const paragraphs = read(`${LSP_AGENTS_DIR}/${name}.md`).split("\n\n");
      const i = paragraphs.findIndex((p) => p.startsWith("When the LSP tool is available"));
      expect(i, `${name}: hint paragraph found`).toBeGreaterThan(0);
      expect(paragraphs[i], `${name}: hint paragraph is byte-identical`).toBe(LSP_HINT);
      expect(paragraphs[i - 1], `${name}: hint directly follows the no-narration paragraph`).toBe(LSP_NO_NARRATION);
    }
    expect(ls(LSP_AGENTS_DIR, ".md").filter((f) => has(`${LSP_AGENTS_DIR}/${f}`, "LSP"))).toEqual(["branch-reviewer.md", "design-reviewer.md", "designer.md", "planner.md"]);
  });

  test("the wiki section, the log entry and the developer notes record the LSP change", () => {
    expectHas("development/wiki/plugins/taskflow/design/workflows.md", ["## LSP for four code-reading agents (2026-11-29, taskflow 3.5.10)", "select:LSP"]);
    expectHas("development/wiki/log.md", ["## [2026-11-29] ingest | taskflow 3.5.10: LSP for designer, design-reviewer, planner and branch-reviewer", "Source: Claude Code 2.1.332, taskflow 3.5.10, branch feature/taskflow-agent-lsp."]);
    expectHas(DEV_NOTES, ["`ToolSearch`, `LSP`"]);
  });
});

describe("verification toolchain: planner and plan checker (taskflow 3.6.0)", () => {
  test("planner and plan checker require the verification toolchain and a test per behavior task", () => {
    expectHas(`${AGENTS}/planner.md`, ["## Verification toolchain", "- Setup:", "- Test:", "- Lint:", "- Format check:", "- Coverage:", "<files>", "**Test:** none — <reason>", "runtime harness"]);
    expectHas(`${WORKFLOWS}/build-task-plan.workflow.js`, ["6. Verification toolchain", "<files>", "runtime harness"]);
  });
});

describe("verification gate: implement script (taskflow 3.6.0)", () => {
  const F = `${WORKFLOWS}/build-task-implement.workflow.js`;

  test("implement.workflow.js: verification gate", () => {
    expectHas(F, [
      "gate: \"sonnet\"",
      "const GATE_RESULT = {",
      "status: { enum: [\"green\", \"red\", \"blocked\"] }",
      "name: { enum: [\"setup\", \"test\", \"lint\", \"format\", \"coverage\"] }",
      "label: \"gate:\" + label",
      "opts.label + \":retry\"",
      "runGate(\"baseline\", null)",
      "runGate(\"final\", baseline)",
      "runGate(\"recheck\", baseline)",
      "label: \"fix:gate\"",
      "\"gate-evidence-\" + BRANCH_SLUG + \"-\"",
      "stage: \"Gate\"",
      "the base is not green, or a toolchain command of the plan is wrong",
      "gateFixerPrompt = (failures) =>",
      "step 7 restores files on the assumption that the tree started clean",
      "inconsistent",
      "## Verification toolchain",
      "--diff-filter=d",
      "test lines added or changed on the branch that target this file",
      "run it through its public entry (its CLI, its hook or the built output)",
      "never covers a file with a runtime harness",
      "read it and assert on its content or path (a shape or pin test)",
      "only the Workflow tool runs",
      "title: \"Gate\"",
      "Never delete, skip or weaken a test",
      "gate: { status: gate.status, head: gate.head, checks: gate.checks, evidencePath: gate.evidencePath }",
    ]);
    expect(followedBy("gatePrompt = (label, baseline) =>", "`${NO_NARRATION}", F)).toBe(true);
    expect(() => parsesAsAsyncBody(read(F))).not.toThrow();
  });

  test("gate declarations precede the baseline call, which precedes the wave loop", () => {
    const src = read(F);
    expect(src).not.toContain("In this mode also run");
    const call = src.indexOf("runGate(\"baseline\", null)");
    for (const d of ["const GATE_RESULT", "const gateEvidencePath", "const gatePrompt", "async function runGate", "const gateSummary"]) {
      const at = src.indexOf(d);
      expect(at, d).toBeGreaterThanOrEqual(0);
      expect(at, d).toBeLessThan(call);
    }
    expect(call).toBeLessThan(src.indexOf("for (let i = 0; i < waves.length; i++)"));
  });

  test("every Gate return carries tasks, waves and minorFindings on its line", () => {
    const lines = read(F).split("\n").filter((l) => l.includes("stage: \"Gate\""));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.filter((l) => !/tasks: .*waves.*minorFindings/.test(l))).toEqual([]);
  });
});

describe("verification gate: README (taskflow 3.6.0)", () => {
  test("README names the verification gate in the implement row and the detected toolchain in the planner row", () => {
    expectHas(`${PLUGIN}/README.md`, ["with a verification gate before and after", "`## Verification toolchain`"]);
  });
});

describe("verification gate: wiki and developer notes (taskflow 3.6.0)", () => {
  test("the verification-gate page records the decisions, the rejected alternatives and what is not verified", () => {
    const PAGE = "development/wiki/plugins/taskflow/design/verification-gate.md";
    expect(read(PAGE).startsWith("# Verification gate: ")).toBe(true);
    expectHas(PAGE, ["## Coverage rule", "## Rejected alternatives", "## Not verified", "gate-evidence-<branch slug>-<label>.txt", "runtime harness", "(decision 2026-12-02, user)"]);
    expectHas("development/wiki/plugins/taskflow/index.md", ["(design/verification-gate.md)"]);
    expectHas("development/wiki/log.md", ["## [2026-12-02] ingest | taskflow 3.6.0: verification toolchain in the plan, pre-review gate in implement", "Source: taskflow 3.6.0, branch feature/build-task-tdd-test-gate."]);
  });

  test("CLAUDE.md and the workflow rule name the verification gate, MODELS.gate and the strict baseline", () => {
    expectHas(DEV_NOTES, ["implementer/reviewer/fixer, verification gate, result-file scribe"]);
    expectHas(WF_RULE, ["`MODELS.gate`", "per-task implementer/reviewer/fixer, verification gate, result-file scribe", "The implementer, reviewer, fixer and verification gate prompts", "(../../../development/wiki/plugins/taskflow/design/verification-gate.md)", "never add an allow-list", "## Verification gate (`build-task-implement.workflow.js`)"]);
  });
});

describe("get-environment as the one availability probe (taskflow 3.7.0)", () => {
  test("build-task, design-task and plan-task read graphmind and jev-api from get-environment, never with their own probes", () => {
    for (const f of [`${SKILL}/SKILL.md`, `${DESIGN_TASK}/SKILL.md`, `${PLAN_TASK}/SKILL.md`]) {
      expect(read(f), f).toMatch(/^allowed-tools:.*"mcp__taskflow__get-environment"/m);
      expectHas(f, ["select:mcp__taskflow__get-environment", "ENV.graphmind === true", "not a JSON object"]);
      expectLacks(f, ["graphmind which", "select:mcp__jev-api__request", "select:mcp__graphmind__gm_search\")"]);
    }
    for (const f of [`${SKILL}/SKILL.md`, `${PLAN_TASK}/SKILL.md`]) expectHas(f, ["ENV.jevApi === true"]);
  });
});

describe("graphmind for pr-author and the design scout (taskflow 3.7.0)", () => {
  test("pr-author holds ToolSearch and the graphmind tools; both pr-author prompts append the flag-gated hint without NO_NARRATION", () => {
    expectHas(`${AGENTS}/pr-author.md`, ["tools: [\"Read\", \"Write\", \"Grep\", \"Glob\", \"Bash\", \"ToolSearch\", \"mcp__graphmind__gm_search\", \"mcp__graphmind__gm_outline\", \"mcp__graphmind__gm_fn\", \"mcp__graphmind__gm_deps\"]"]);
    const SHIP = `${WORKFLOWS}/build-task-ship.workflow.js`;
    const src = read(SHIP);
    expect(src.split("gmHint(\"to look up the changed symbols the PR body describes\", JSON.stringify(REPO))").length - 1).toBe(2);
    const pr = src.slice(src.indexOf("const prOpts ="), src.indexOf("if (!prText)"));
    expect(pr.split("gmHint(").length - 1).toBe(2);
    expect(pr).not.toContain("NO_NARRATION");
    expectHas(`${BT_WF}/ship.md`, ["the ci-fixer and the pr-author get a hint to use the graphmind MCP tools"]);
  });

  test("the scout leaves the Explore agent only under graphmind and then gets the hint", () => {
    const F = `${WORKFLOWS}/build-task-design.workflow.js`;
    expectHas(F, [
      "Do not design anything. Structured output only.${gmHint(\"to survey the repository's modules\", JSON.stringify(REPO))}`;",
      "const scoutOpts = { label: \"scout\", phase: \"Scout\", schema: SCOUT_SCHEMA, model: MODELS.scout };",
      "const scout = await agent(scoutPrompt, USE_GRAPHMIND ? scoutOpts : { ...scoutOpts, agentType: \"Explore\" });",
    ]);
    expectHas(DESIGN_REF, ["the scout runs as a default subagent with a graphmind hint", "`GRAPHMIND_AVAILABLE` only adds a hint to the designer and design-reviewer prompts"]);
  });
});

describe("get-environment cache, chisle and restricted-agent graphmind documentation (taskflow 3.7.0)", () => {
  test("README, developer notes, workflow rule, wiki and log record the 3.7.0 changes", () => {
    expectHas(`${PLUGIN}/README.md`, ["The answer is cached for the session", "`chisle` (the chisle plugin is enabled in the same settings)", "ponytail-review, chisle-review and the CodeRabbit CLI", "plus the optional ponytail, chisle and CodeRabbit jobs"]);
    expectHas(DEV_NOTES, ["the skill reads `mcp__taskflow__get-environment` once (step 2.1)", "get-environment is the only availability probe", "`decider` one of Read, Grep, Glob, `ToolSearch` and the graphmind tools (read-only by instruction)", "plus `ToolSearch` and the graphmind tools) carry one too", "`chisle:chisle-review`", "ci-fixer, pr-author and the scout (plus explorers and planner)"]);
    expectLacks(DEV_NOTES, ["probes graphmind and jev-api itself", "it probes graphmind, derives", "the skill probes graphmind and jev-api once"]);
    expectHas(WF_RULE, ["The scout leaves Explore under graphmind", "ponytail and chisle jobs, spec checker and fixer on `sonnet`", "the `mcp__taskflow__get-environment` call", "the script adds the ponytail, chisle and coderabbit review jobs"]);
    expectLacks(WF_RULE, ["The scout stays on `agentType: \"Explore\"`", "select:mcp__graphmind__gm_search` probe"]);
    expectHas("development/wiki/plugins/taskflow/design/review-task.md", ["cached in module memory", "`session.compact` is passed past every user-tier hook", "`graphmind which` exiting 0 in the session cwd"]);
    expectLacks("development/wiki/plugins/taskflow/design/review-task.md", ["fails to `false`; nothing is cached"]);
    expectHas("development/wiki/plugins/taskflow/design/workflows.md", ["Restricted agents and graphmind (2026-12-03, taskflow 3.7.0", "the scout leaves the built-in `Explore` agent under graphmind"]);
    expectLacks("development/wiki/plugins/taskflow/design/workflows.md", ["The scout stays on `agentType: \"Explore\"` because"]);
    expectHas("development/wiki/log.md", ["## [2026-12-03] ingest | taskflow 3.7.0: get-environment session cache, chisle-review job, graphmind for restricted agents"]);
  });
});
