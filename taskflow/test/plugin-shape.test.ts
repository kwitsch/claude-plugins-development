import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const PLUGIN = "taskflow/assets";
const SKILL = `${PLUGIN}/skills/build-task`;
const DISPATCH = `${PLUGIN}/skills/dispatch-task`;
const REVIEW_TASK = `${PLUGIN}/skills/review-task`;
const SPEC_TASK = `${PLUGIN}/skills/spec-task`;
const PLAN_TASK = `${PLUGIN}/skills/plan-task`;
const SPEC_REF = `${SPEC_TASK}/workflows/spec.md`;
const PLAN_REF = `${PLAN_TASK}/workflows/plan.md`;
const DESIGN_TASK = `${PLUGIN}/skills/design-task`;
const DESIGN_REF = `${DESIGN_TASK}/workflows/design.md`;
const BT_WF = `${SKILL}/workflows`;
const AGENTS = `${PLUGIN}/agents`;
const WORKFLOWS = `${PLUGIN}/workflows`;
const DEV_NOTES = "taskflow/CLAUDE.md";
const WF_RULE = "taskflow/.claude/rules/workflows.md";
const DISPATCH_RULE = "taskflow/.claude/rules/dispatch-task.md";
const TREE = [PLUGIN, DEV_NOTES, "taskflow/.claude/rules"];
const NO_NARRATION_CONST = "const NO_NARRATION = \"No narrative text between tool calls — call tools silently and speak only in your final message (the report or structured output). Write that final message in English, whatever the language of the task or its inputs; commit messages are not covered.\";";
const GERMAN = /\b(und|oder|nicht|wird|werden|auch|sowie|sind|eine|einen|kein|keine|wenn|dass|immer|nie|schritt)\b/i;
const BT_NAMES = ["design", "spec", "plan", "implement", "ship"];
const USAGE_DOCS = ["implement", "ship"].map((n) => `workflows/${n}.md`);

const abs = (rel: string): string => join(ROOT, rel);

const read = (rel: string): string => readFileSync(abs(rel), "utf8");

const has = (rel: string, s: string): boolean => read(rel).includes(s);

const nonEmpty = (rel: string): boolean => existsSync(abs(rel)) && statSync(abs(rel)).size > 0;

const countLines = (rel: string, s: string): number => read(rel).split("\n").filter((l) => l.includes(s)).length;

const ls = (rel: string, suffix: string): Array<string> => readdirSync(abs(rel)).filter((f) => f.endsWith(suffix)).sort();

function files(rels: Array<string>): Array<string> {
  return rels.flatMap((rel) => (statSync(abs(rel)).isDirectory() ? files(readdirSync(abs(rel)).map((n) => `${rel}/${n}`)) : [rel]));
}

const sweep = (rels: Array<string>, re: RegExp): Array<string> => files(rels).filter((f) => read(f).split("\n").some((l) => re.test(l)));

const lit = (s: string): string => s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

function followedBy(head: string, next: string, rel: string): boolean {
  const lines = read(rel).split("\n");

  return lines.some((l, i) => l.includes(head) && (l.includes(next) || (lines[i + 1] ?? "").includes(next)));
}

const AsyncFunction = (async () => {}).constructor;

function parsesAsAsyncBody(src: string): void {
  Reflect.construct(AsyncFunction, [src.replace(/^export /m, "")]);
}

function section(rel: string, heading: string): string {
  const lines = read(rel).split("\n");
  const start = lines.indexOf(heading);

  if (start < 0) {
    return "";
  }

  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));

  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

function expectHas(rel: string, literals: Array<string>): void {
  for (const s of literals) {
    expect(has(rel, s), `${rel} should contain ${s}`).toBe(true);
  }
}

function expectLacks(rel: string, literals: Array<string>): void {
  for (const s of literals) {
    expect(has(rel, s), `${rel} should not contain ${s}`).toBe(false);
  }
}

function expectEnglishComments(rel: string): void {
  const text = read(rel);

  expect(text).not.toMatch(/[äöüßÄÖÜ]/);

  const comments = text.split("\n").map((l) => /\/\/.*/.exec(l)?.[0]).filter((c): c is string => c !== undefined);

  expect(comments.filter((c) => GERMAN.test(c))).toEqual([]);
}

describe("developer notes and assets", () => {
  test("no design-to-spec mention survives in the assets or the developer notes", () => {
    expect(sweep(TREE, /design-to-spec/)).toEqual([]);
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
    for (const f of USAGE_DOCS) {
      expect(nonEmpty(`${SKILL}/${f}`)).toBe(true);
    }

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
      expect(nonEmpty(f)).toBe(true);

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

    for (const l of read(F).split("\n").filter((x) => x.includes("AskUserQuestion"))) {
      expect(l).toMatch(/^allowed-tools:|decide skill \(AskUserQuestion|never call `AskUserQuestion` directly/);
    }
  });

  test("build-task takes the task text from $ARGUMENTS, not a named argument", () => {
    const fm = /^---\r?\n[\s\S]*?\r?\n---/.exec(read(F))?.[0] ?? "";

    expect(fm.length).toBeGreaterThan(0);
    expect(fm).not.toMatch(/^arguments:/m);
    expect(read(F)).not.toContain("$task_description");
    expect(read(F).split("$ARGUMENTS")).toHaveLength(2);
  });

  test("build-task SKILL.md and scripts drop the stale citations; step 5 has no /steward line", () => {
    expectLacks(`${SKILL}/SKILL.md`, ["/steward", "when the ship return's `platform` is `github`", "Without `--headless` and without `--skip-branch-check`"]);

    expectHas(`${SKILL}/SKILL.md`, ["or \"PR/MR skipped at the user's request\".\n   With `--headless`, the report also lists every `Decided ...` line"]);

    expectLacks(`${SKILL}/SKILL.md`, ["script-authoring", "Fixed 2026-08-22"]);

    for (const n of ["design", "plan", "implement", "ship"]) {
      expectLacks(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["script-authoring", "Fixed 2026-08-22"]);
    }
  });
});

describe("workflows/", () => {
  test("every workflow script declares export const meta; spec-driven-delivery is gone", () => {
    for (const n of ls(WORKFLOWS, ".workflow.js")) {
      expectHas(`${WORKFLOWS}/${n}`, ["export const meta = {"]);
    }

    expect(existsSync(abs(`${WORKFLOWS}/spec-driven-delivery.workflow.js`))).toBe(false);
  });

  test("every agentType referenced by the workflows has a matching agents/*.md file", () => {
    for (const f of ls(WORKFLOWS, ".workflow.js").map((n) => `${WORKFLOWS}/${n}`)) {
      const names = new Set([...read(f).matchAll(/taskflow:([a-z-]+)/g)].map((m) => m[1]));

      for (const n of names) {
        expect(existsSync(abs(`${AGENTS}/${n}.md`))).toBe(true);
      }
    }
  });
});

describe("build-task scripts", () => {
  test("build-task design-pipeline scripts parse as async function bodies", () => {
    for (const f of ls(WORKFLOWS, ".workflow.js").filter((n) => n.startsWith("build-task-"))) {
      expect(() => parsesAsAsyncBody(read(`${WORKFLOWS}/${f}`))).not.toThrow();
    }
  });

  test("design.workflow.js: meta, five phases, args guards, NO_NARRATION on every inline prompt, graphmind path, lens-checked scribe, size agent, SIZE-keyed designer, blocked exits", () => {
    const F = `${WORKFLOWS}/build-task-design.workflow.js`;

    expect(nonEmpty(F)).toBe(true);

    expectHas(F, ["export const meta = {", "name: \"build-task-design\"", "function decodeArgs", "decodeArgs([\"TASK\", \"EXPLORE_PATH\", \"DRAFT_PATH\"], { GRAPHMIND_AVAILABLE: false, REPO_PATH: \"\" })", NO_NARRATION_CONST, "scoutPrompt = `${NO_NARRATION}", "`${NO_NARRATION}\\n\\nYou are a read-only codebase explorer", "seenProposedNames", "explorer: \"haiku\"", "scribe: \"haiku\"", "size: \"haiku\"", "required: [\"subsystems\"]", "mcp__graphmind__gm_search", "mcp__graphmind__gm_memory_search", "project: \"${REPO}\"", "GRAPHMIND_AVAILABLE=true requires a non-empty absolute REPO_PATH", "must be an absolute path", "{ title: \"Scout\"", "{ title: \"Explore\"", "{ title: \"Scribe\"", "{ title: \"Size\"", "{ title: \"Design\"", "phase(\"Scout\")", "phase(\"Explore\")", "phase(\"Scribe\")", "phase(\"Size\")", "phase(\"Design\")", "label: s.name", "## Lens: ", "_End of lens: ", "lensHeaders", "lensFooters", "agentType: \"taskflow:explore-scribe\"", "stage: \"Scout\"", "stage: \"Explore\"", "stage: \"Scribe\"", "<<<BEGIN>>>", "label: \"scribe:retry\"", "scribe could not write EXPLORE_PATH", "explorePath: EXPLORE_PATH", "select:mcp__taskflow__size-task", "label: \"size\"", "label: \"size:retry\"", "size: { enum: [\"S\", \"M\", \"L\", \"XL\"] }", "M (size agent returned no result; default)", "own reasoning", "status: \"blocked\"", "\"Re-run explore\"", "\"Retry the design\"", "\"Run another design round\"", "id: \"explore\"", "id: \"design-blocked\"", "id: \"review-failed\"", "id: \"findings\"", "open design questions", "const DESIGN_MODEL = { S: { model: \"sonnet\", effort: \"medium\" }, M: { model: \"sonnet\", effort: \"high\" }, L: { model: \"opus\", effort: \"medium\" }, XL: { model: \"opus\", effort: \"high\" } };", "const designerModel = (s) => DESIGN_MODEL[String(s).toUpperCase()] || DESIGN_MODEL.M;", "const DESIGNER = designerModel(SIZE);", "model: DESIGNER.model, effort: DESIGNER.effort", "model: DESIGNER.model, effort: \"medium\"", "function hasContaminatedKeypoints", "if (d === null || hasContaminatedKeypoints(d))", "never embedded as text/tags", "agentType: \"taskflow:designer\"", "agentType: \"taskflow:design-reviewer\"", "Read the exploration file at ${EXPLORE_PATH} before designing", "per your role", "Apply your full checklist (role definition)", "minorFindings: (review.findings || []).filter((f) => f.severity === \"minor\")"]);

    expectHas(F, ["mcp__taskflow__check-file", "report its lens headers and footers as the tool answers them", "Do not write anything. Check ${EXPLORE_PATH} with mcp__taskflow__check-file (lenses: true)"]);

    expect(countLines(F, "phase(\"")).toBe(5);
    expect(followedBy("graphmindExplorePrompt = (s) =>", "`${NO_NARRATION}\\n\\nYou are a read-only codebase explorer", F)).toBe(true);
    expect(followedBy("explorerPrompt = (s) =>", "`${NO_NARRATION}", F)).toBe(true);
    expect(followedBy("sizePrompt =", "`${NO_NARRATION}", F)).toBe(true);

    expectLacks(F, ["difficulty", "resumeNote", "AGENTS", "ROLE", "SKILL_DIR", "SPEC_PATH", "explore:", "wc -c", "MIN_WRITE_RATIO", "minBytes", "expectedBytes", "Recorded project knowledge", "scribePrompt = `${NO_NARRATION}", "explorationBlock", "phase(\"Spec\")", "agent definition", "RESUME", "USER_INPUT", "user_input_required"]);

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

      expect(nonEmpty(f)).toBe(true);

      expectHas(f, ["export const meta = {", "function decodeArgs", "args global is "]);

      expect(read(f)).toMatch(new RegExp(`name:[ \\t]*["']build-task-${n}["']`));

      expectHas(f, [NO_NARRATION_CONST]);

      expect(read(f)).toMatch(/stage:[ \t]*["']args["']/);

      expectLacks(f, ["Date.now()", "Math.random()", "new Date()"]);

      if (n === "spec") {
        expectLacks(f, ["agentType: AGENTS."]);
      }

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

const allAgents = (): Array<string> => ls(AGENTS, ".md").map((f) => f.replace(/\.md$/, ""));

describe("agents", () => {
  test("every agent file has a matching name frontmatter", () => {
    for (const a of allAgents()) {
      expect(read(`${AGENTS}/${a}.md`)).toMatch(new RegExp(`^name:[ \\t]*${lit(a)}$`, "m"));
    }
  });

  test("all agent files declare a bare model alias", () => {
    for (const a of allAgents()) {
      expect(read(`${AGENTS}/${a}.md`)).toMatch(/^model: (haiku|sonnet|opus)$/m);
    }
  });

  test("all agent descriptions are INTERNAL ONLY (no model auto-selection)", () => {
    for (const a of allAgents()) {
      expectHas(`${AGENTS}/${a}.md`, ["description: INTERNAL ONLY"]);
    }
  });

  test("all agent files forbid narrative text between tool calls", () => {
    for (const a of allAgents()) {
      expectHas(`${AGENTS}/${a}.md`, ["No narrative text between tool calls"]);
    }
  });

  test("every role file except pr-author requires an English final message", () => {
    const others = ls(AGENTS, ".md").filter((f) => f !== "pr-author.md");

    for (const f of others) {
      expectHas(`${AGENTS}/${f}`, ["Write that final message in English, whatever the language of the task or its inputs; commit messages are not covered."]);
    }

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

    for (const t of ["AskUserQuestion", "Agent", "ToolSearch", "mcp__taskflow__get-environment"]) {
      expect(read(D)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
    }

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

    expectLacks(F, ["git worktree add", "git checkout -b"]);
  });

  test("taskflow docs describe build-task worktree creation", () => {
    expectHas(`${PLUGIN}/README.md`, ["creates a `feature/<slug>` worktree"]);
  });

  test("ci-monitor collects a rerunId per failed job; ci-fixer consumes it", () => {
    for (const f of [`${AGENTS}/ci-monitor.md`, `${AGENTS}/ci-fixer.md`, `${WORKFLOWS}/build-task-ship.workflow.js`]) {
      expectHas(f, ["rerunId"]);
    }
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
    for (const n of ["design", "spec", "plan"]) {
      expectLacks(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["fable"]);
    }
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
    for (const f of [`${PLUGIN}/README.md`, DESIGN_REF, PLAN_REF, `${BT_WF}/implement.md`, `${BT_WF}/ship.md`]) {
      expectLacks(f, ["claude-opus-4-8"]);
    }

    for (const f of [`${PLUGIN}/README.md`, DESIGN_REF, PLAN_REF]) {
      expectLacks(f, ["fable"]);
    }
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

    for (const p of ["name: dispatch-task", "\"Bash\"", "\"AskUserQuestion\""]) {
      expect(fm).toContain(p);
    }

    for (const p of ["\"Agent\"", "\"Skill\"", "\"Bash(git:*)\"", "TaskCreate"]) {
      expect(fm).not.toContain(p);
    }
  });

  test("dispatch-task takes the task text from $ARGUMENTS, not a named argument", () => {
    const fm = /^---\r?\n[\s\S]*?\r?\n---/.exec(read(F))?.[0] ?? "";

    expect(fm.length).toBeGreaterThan(0);
    expect(fm).not.toMatch(/^arguments:/m);
    expect(read(F)).not.toContain("$task_description");
    expect(read(F).split("$ARGUMENTS")).toHaveLength(2);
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
    for (const t of ["Bash", "Skill", "ToolSearch", "Workflow", "mcp__taskflow__get-environment"]) {
      expect(read(F)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
    }
  });

  test("review-task parses --size and --spec, sizes itself, maps size to level, reads the environment and runs the stage workflow by name", () => {
    expectHas(F, ["--size=", "mcp__taskflow__size-task", "own reasoning", "Review level: <level> (size <X>)", "`S` → `medium`, `M` → `high`, `L` → `xhigh`, `XL` → `max`", "git status --porcelain", "git add -A", "--spec=", "Invalid --spec \"<v>\": no such file.", "realpath", "taskflow:review-task-stages", "select:mcp__taskflow__get-environment", "mcp__taskflow__get-environment", "Never use `scriptPath`", "Environment: graphmind <yes|no>, ponytail-review <yes|no>, coderabbit <yes|no>, chisle-review <yes|no>", "object of five booleans, `graphmind`, `ponytail`, `coderabbit`,", "all five `false`", "workflows/review.md", "MODE: \"full\"", "MODE: \"fix\"", "[object Object]", "Commit pending changes before review", "Apply leftover review changes", "Plugin root: ${CLAUDE_PLUGIN_ROOT}", "args global is undefined"]);

    expectLacks(F, ["--fix", "--use-credits", "ponytailReview", "scriptPath:", "Apply code-review fixes", "advisor"]);

    expectLacks(F, ["jev-api <yes", "jevApi", "six booleans", "all six"]);

    expectLacks(`${REVIEW_TASK}/workflows/review.md`, ["advisor"]);

    expectLacks(`${WORKFLOWS}/review-task-stages.workflow.js`, ["advisor"]);

    expectHas(`${PLUGIN}/README.md`, ["as one JSON object of five booleans: `graphmind` (graphmind's `gm_search` is listed"]);

    const size = read(F).indexOf("then the `--size=<v>` token");

    expect(size).toBeGreaterThan(-1);
    expect(size).toBeLessThan(read(F).indexOf("then the `--spec=<path>` token"));
  });

  test("review-task SKILL.md has no load-time exclamation-backtick sequence and mentions Co-Authored-By only to forbid it", () => {
    expectLacks(F, ["!`"]);

    const lines = read(F).split("\n").filter((l) => l.includes("Co-Authored-By"));

    expect(lines.length).toBeGreaterThan(0);

    for (const l of lines) {
      expect(l).toMatch(/\bno\b/i);
    }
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
    expect(t.match(/git switch/g)).toHaveLength(1);
    expect(t.indexOf("git switch <BRANCH_NAME>")).toBeGreaterThan(h8a);
    expect(t.indexOf("git switch <BRANCH_NAME>")).toBeLessThan(h9);
    expect(t.slice(h11, h12)).not.toContain("git switch");
    expect(t.slice(h8, h8a)).toContain("step 8a");
    expect(t.slice(h10, h10a)).toContain("step 10a");
  });

  test("review-task takes --headless, strips it before --size and routes decisions through taskflow:decide", () => {
    expect(read(F)).toMatch(/^argument-hint: "\[--headless\] \[--size=S\|M\|L\|XL\] \[--spec=<path>\] \[base ref\]"$/m);

    for (const t of ["AskUserQuestion", "Agent"]) {
      expect(read(F)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
    }

    expectHas(F, ["## Decisions", "Skill(skill: \"taskflow:decide\", args: \"[--headless] <JSON>\")", "`DECISIONS:`", "never call `AskUserQuestion` directly", "`Decided ...`"]);

    const strip = read(F).indexOf("Strip `--headless` first");

    expect(strip).toBeGreaterThan(-1);
    expect(strip).toBeLessThan(read(F).indexOf("then the `--size=<v>` token"));

    for (const l of read(F).split("\n").filter((x) => x.includes("AskUserQuestion"))) {
      expect(l).toMatch(/^allowed-tools:|never call `AskUserQuestion` directly/);
    }
  });
});

describe("decide skill", () => {
  const F = `${PLUGIN}/skills/decide/SKILL.md`;

  test("decide frontmatter: name, AskUserQuestion and Agent allowed, model-invocable, inline", () => {
    expect(read(F)).toMatch(/^name:[ \t]*decide$/m);

    for (const t of ["AskUserQuestion", "Agent"]) {
      expect(read(F)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
    }

    expect(read(F)).not.toMatch(/^disable-model-invocation:[ \t]*true/m);
    expect(read(F)).not.toMatch(/^context:[ \t]*fork/m);
  });

  test("decide body: --headless, advisor first, taskflow:decider fallback, DECISIONS line, error texts, no exclamation-backtick", () => {
    expectHas(F, ["--headless", "advisor()", "taskflow:decider", "DECISIONS:", "decide: invalid input:", "decide: no headless decision:", "Decided <id>: <answer> (<BY>: <reason>)", "Headless never falls back to `AskUserQuestion`"]);

    expectLacks(F, ["!`"]);

    expectHas(F, ["# decide — one decision step for taskflow's skills", "build-task, design-task, review-task, spec-task and plan-task"]);
  });
});

describe("a decide return is never the end of the turn", () => {
  for (const name of ["decide", "build-task", "design-task", "spec-task", "plan-task", "review-task"]) {
    test(`${name} SKILL.md says the turn goes on after a decide return`, () => {
      expect(read(`${PLUGIN}/skills/${name}/SKILL.md`)).toMatch(/(?:A decide return|These lines) (?:is|are) never the end of the turn/);
    });
  }
});

describe("spec-task and plan-task skills", () => {
  const SKILLS = [
    { name: "spec-task", input: "draft", dir: SPEC_TASK, ref: SPEC_REF, script: "taskflow:build-task-spec", extra: ["`reviewed` = `REVIEWED`", "\"id\": \"intent\"", "Does this spec match the approved design?", "draft-"] },
    { name: "plan-task", input: "spec", dir: PLAN_TASK, ref: PLAN_REF, script: "taskflow:build-task-plan", extra: ["Hand-over values: `path` = `OUTPUT_PATH`", "select:mcp__taskflow__get-environment", "ENV.graphmind === true", "git rev-parse --show-toplevel", "Does this plan implement the approved spec?", "spec-"] },
  ];

  for (const s of SKILLS) {
    const F = `${s.dir}/SKILL.md`;

    test(`${s.name} SKILL.md: contract, sizing, decide routing, resume cap, acceptance and RESULT line`, () => {
      expect(nonEmpty(F)).toBe(true);
      expect(read(F)).toMatch(new RegExp(`^name: ${s.name}$`, "m"));
      expect(read(F)).toMatch(new RegExp(`^argument-hint: "\\[--headless\\] \\[--size=S\\|M\\|L\\|XL\\] <${s.input} path>"$`, "m"));

      for (const t of ["Read", "Workflow", "ToolSearch", "Skill", "mcp__taskflow__size-task"]) {
        expect(read(F)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
      }

      expectHas(F, [`name: ${s.name}`, "[--headless] [--size=S|M|L|XL]", "Invalid --size \"<v>\": use S, M, L or XL.", "taskflow:decide", "Skill(skill: \"taskflow:decide\", args: \"[--headless] <JSON>\")", "`DECISIONS:`", "select:mcp__taskflow__size-task", "Size: <SIZE> (from --size)", "own reasoning", "user_input_required", "conflict", "rounds_exhausted", "Run another correction round", "Accept the", "`{id, question, answer}`", "the pipeline files stay out of this conversation", "\"Stop\"", "\"Yes — proceed\", \"No — needs changes\"", "did not converge after 3 resumes", "rejected the", "Print no `RESULT:` line and no JSON", "is not the end of the turn", "Hand-over values:", s.script, "args global is undefined", "Never use `scriptPath`", "Plugin root: ${CLAUDE_PLUGIN_ROOT}", "DECISIONS_SO_FAR", "`Decided ...`", `${s.name}: `, "workflows/"]);

      expectHas(F, s.extra);

      expectLacks(F, ["!`", "context: fork", "disable-model-invocation"]);

      for (const l of read(F).split("\n").filter((x) => x.includes("AskUserQuestion"))) {
        expect(l).toMatch(/never call `AskUserQuestion` directly/);
      }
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

    for (const t of ["Read", "Bash", "Workflow", "ToolSearch", "Skill", "Agent"]) {
      expect(read(F)).toMatch(new RegExp(`^allowed-tools:.*"${t}"`, "m"));
    }

    expectHas(F, ["taskflow:build-task-design", "args global is undefined", "Never use `scriptPath`", "Plugin root: ${CLAUDE_PLUGIN_ROOT}", "Skill(skill: \"taskflow:decide\", args: \"[--headless] <JSON>\")", "`DECISIONS:`", "context: whyItMatters", "Re-run explore", "Retry the design", "Run another design round", "subagent_type: \"taskflow:designer\"", "There is no StructuredOutput tool in this run", "<openQuestions", "DECISIONS_SO_FAR", "\"id\": \"intent\"", "\"Yes — proceed\", \"No — needs changes\"", "\"id\": \"changes\"", "headless design did not converge after 3 re-runs", "headless intent check rejected the design without corrections", "Print no `RESULT:` line and no JSON", "is not the end of the turn", "Hand-over values:", "design-task: missing task prompt", "Size: <sizeLine>", "`Decided ...`", "workflows/design.md", "select:mcp__taskflow__get-environment", "ENV.graphmind === true", "explore-<slug>.md", "draft-<slug>.md"]);

    expectLacks(F, ["!`", "context: fork", "disable-model-invocation", "--size="]);

    for (const l of read(F).split("\n").filter((x) => x.includes("AskUserQuestion"))) {
      expect(l).toMatch(/never call `AskUserQuestion` directly/);
    }
  });

  test("design-task ships the design script's usage reference with the merged contract", () => {
    expect(nonEmpty(DESIGN_REF)).toBe(true);

    expectHas(DESIGN_REF, ["taskflow:build-task-design", "args global is undefined", "const args = { … }", "stage: 'args'", "`TASK`", "`EXPLORE_PATH`", "`DRAFT_PATH`", "`GRAPHMIND_AVAILABLE`", "`REPO_PATH`", "`explorePath`", "`subsystems`", "`blocked`", "`minorFindings`", "haiku", "with the Write tool", "`GRAPHMIND_AVAILABLE` only adds a hint to the designer and design-reviewer prompts", "`taskflow:explore-scribe`", "`## Lens: <name>`", "`_End of lens: <name>_`", "| `Scout`", "| `Explore`", "| `Scribe`", "mcp__taskflow__size-task", "never by re-running this script's Design stage"]);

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

    expect(read(`${AGENTS}/shipper.md`)).not.toMatch(/\b(ba)?sh\s+"?<resolved/);

    expectHas(`${BT_WF}/ship.md`, ["`node \"<PLUGIN_ROOT>/bin/ship-pr.mjs\"`"]);
  });

  test("build-task injects CLAUDE_PLUGIN_ROOT and passes PLUGIN_ROOT to the delivery workflow", () => {
    expectHas(`${SKILL}/SKILL.md`, ["CLAUDE_PLUGIN_ROOT", "PLUGIN_ROOT", "`bin/ship-pr.mjs` path from it"]);

    expectLacks(`${SKILL}/SKILL.md`, ["ship-ensure-mergeable", "degrades to `mergeState: 'unknown'`"]);
  });

  test("build-task captures the plugin root via bare substitution, never a load-time shell injection", () => {
    expectHas(`${SKILL}/SKILL.md`, ["Plugin root: ${CLAUDE_PLUGIN_ROOT}"]);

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
});

describe("PR/MR body handoff (pr-author → shipper)", () => {
  const SHIP = `${WORKFLOWS}/build-task-ship.workflow.js`;

  test("build-task passes SCRATCH_DIR to the delivery workflow", () => {
    expectHas(`${SKILL}/SKILL.md`, ["SCRATCH_DIR"]);
  });

  test("PR_TEXT schema hands off bodyPath, not an inline body", () => {
    expectHas(SHIP, ["bodyPath: { type: \"string\" }", "required: [\"title\", \"bodyPath\"]"]);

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
});

describe("decide documentation", () => {
  test("README documents the decide skill, --headless and the decider agent", () => {
    expectHas(`${PLUGIN}/README.md`, ["| `decide`", "| `decider`", "decide/", "decider.md", "12 agents", "/taskflow:build-task --headless", "| `branch-reviewer`", "branch-reviewer.md"]);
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

      expect(nonEmpty(f)).toBe(true);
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
    for (const f of [DESIGN_REF, PLAN_REF]) {
      expectHas(f, ["`GRAPHMIND_AVAILABLE`", "`REPO_PATH`"]);
    }
  });

  test("the workflow rule documents the conditional graphmind path and README mentions graphmind", () => {
    expectHas(WF_RULE, ["## Conditional graphmind path (build-task explorers, delivery planner)", "graphmindExplorePrompt"]);

    expectHas(`${PLUGIN}/README.md`, ["the `get-environment` tool runs `graphmind which`"]);
  });

  test("taskflow carries no repo-explorer references", () => {
    for (const p of ["repo-explorer", "EXPLORE_TOOL_AVAILABLE", "explore_repository"]) {
      expect(sweep(TREE, new RegExp(lit(p), "i"))).toEqual([]);
    }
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

    for (const p of ["implementerPrompt = (t, isolated) =>", "reviewerPrompt = (t, implReport, isolated) =>", "fixerPrompt = (t, findings, worktreePath, branch) =>"]) {
      expect(followedBy(p, "`${NO_NARRATION}", F)).toBe(true);
    }

    expect(read(F).toLowerCase()).toContain("bash redirection");
    expect(countLines(F, "BASH_SHAPE_HINT")).toBe(6);
    expect(countLines(F, "${BASH_SHAPE_HINT}")).toBe(5);

    expectHas(F, ["const BASH_SHAPE_HINT = \"Bash commands: the worktree-isolation guard refuses $(...), ${!var}, git -C and a cd to a computed path before git", "into a file in \" + SCRATCH_DIR + \" with the Write tool"]);

    expectLacks(F, ["TASKFLOW_JSON_EOF", "<<'", "WRITE_VIA_BASH_NOT_WRITE_EDIT", "NEVER the Write or Edit tool", "retryPrompt", "classify", "PINNED_OPUS", "difficulty", "agent definition", "stage: \"done\"", "even for wave size 1", "tasks.length > 4", "SPEC_PATH", "BASE_BRANCH", "\"worktreePath\", \"testEvidence\", \"deviations\"", "testEvidence: { type: \"string\" }"]);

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

    expect(read(F)).not.toMatch(/prText\.body\b/);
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

    expectHas(F, ["Skill(skill: \"taskflow:plan-task\", args: \"--size=<SIZE> <SPEC_PATH>\")", "A last line starting `plan-task:`", "the plan findings", "`findings` of plan-task's hand-over values", "{PLAN_PATH, IMPLEMENT_PATH, BRANCH_NAME, SCRATCH_DIR, GRAPHMIND_AVAILABLE, REPO_PATH}", "Skill(skill: \"taskflow:review-task\", args: \"--size=<SIZE> --spec=<SPEC_PATH> <BASE_BRANCH>\")", "routes every fix that would contradict the spec through `decide` itself", "unresolved findings and the spec decisions", "{\"size\": \"<SIZE>\", \"level\": \"<level>\", \"commits\": [", "{SPEC_PATH, PLAN_PATH, IMPLEMENT_PATH, REVIEW_PATH, PR_BODY_PATH, BRANCH_NAME, BASE_BRANCH, PLUGIN_ROOT, GRAPHMIND_AVAILABLE, REPO_PATH}", "PR/MR skipped at the user", "`SIZE` picks the designer model, the planner model and the review level.", "plannerModel", "never retry the merge", "half-implemented plan", "The one error rule for the script sub-steps"]);

    expectLacks(F, ["CLAUDE_PLUGIN_ROOT}/workflows", "Review error", "`S` or `M` → `high`", "taskflow:review-finder", "taskflow:review-verifier", "taskflow:fix-applier", "LEVEL, GRAPHMIND_AVAILABLE", "{SPEC_PATH, PLAN_PATH, SIZE, GRAPHMIND_AVAILABLE, REPO_PATH, JEV_AVAILABLE}", "Then check every commit"]);

    expect(countLines(F, "--spec=<SPEC_PATH>")).toBe(1);

    expectHas(F, ["verification gate"]);

    expect(countLines(F, "taskflow:spec-task") + countLines(F, "taskflow:plan-task")).toBeGreaterThanOrEqual(2);
  });

  test("explore scribe is the explore-scribe agent with the check-file lens report, a lens header/footer check and one retry; implement persist keeps the exact-size check", () => {
    const ex = `${WORKFLOWS}/build-task-design.workflow.js`;

    expectHas(ex, ["Retry: the file may already exist from an earlier attempt; Read it first, then overwrite it.", "{ ...scribeOpts, label: \"scribe:retry\" })", "const lensProblems = (w) =>", "missing lens header(s): ", "lens header(s) without footer: ", "differ from the expected lenses in count or order", "Do not write anything. Check ", "mcp__taskflow__check-file"]);

    expectLacks(ex, ["TASKFLOW_MD_EOF", "NEVER the Write or Edit tool", "scribeRetryPrompt", "isIntactRetry", "printf", "w.bytes", "0.9"]);

    expectHas(`${AGENTS}/explore-scribe.md`, ["tools: [\"Read\", \"Write\", \"ToolSearch\", \"mcp__taskflow__check-file\"]", "with the Write tool", "Read the file back", "never what the prompt contained", "select:mcp__taskflow__check-file", "exactly as answered", "never re-check an answer by reading the file"]);

    expectHas(DESIGN_REF, ["with the Write tool", "`mcp__taskflow__check-file`"]);

    for (const n of ["design", "implement"]) {
      expectLacks(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["printf", "retryPrompt"]);
    }

    expectLacks(DESIGN_REF, ["heredoc"]);

    for (const n of ["implement"]) {
      const f = `${WORKFLOWS}/build-task-${n}.workflow.js`;

      expect(countLines(f, "w.bytes === expectedBytes || w.bytes === expectedBytes + 1")).toBe(1);

      expectLacks(f, ["0.9"]);

      expectLacks(`${BT_WF}/${n}.md`, ["heredoc"]);

      expectHas(`${BT_WF}/${n}.md`, ["with the Write tool", "a trailing newline"]);
    }

    for (const d of [WF_RULE, DESIGN_REF, `${BT_WF}/implement.md`]) {
      expectLacks(d, ["that count plus one", "byte count is verified"]);
    }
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
    expectHas(`${AGENTS}/ci-monitor.md`, ["never Write, Edit or NotebookEdit, and never a Bash command that changes files or git state.", "tools: [\"Bash\", \"ToolSearch\", \"mcp__plugin_jev-api_jev__request\"]", "the orchestrating workflow re-dispatches you"]);

    expectHas(`${AGENTS}/pr-author.md`, ["names the pipeline result files (implement result, review result) plus the spec and plan paths", "Match the repo's documentation language (README/existing PRs)."]);

    expectLacks(`${AGENTS}/pr-author.md`, ["structured pipeline", "Write that final message in English"]);

    expectHas(`${AGENTS}/planner.md`, ["Write the ENTIRE plan in English"]);

    for (const r of ["planner", "worktree-merger", "pr-author", "shipper", "ci-monitor", "ci-fixer"]) {
      expectLacks(`${AGENTS}/${r}.md`, ["agent definition"]);
    }
  });

  test("no spec-driven-delivery mention survives in the plugin or its developer notes", () => {
    expect(sweep(TREE, /spec-driven-delivery/)).toEqual([]);
  });

  test("dev notes and README describe the five build-task scripts, the role files and the size-driven choices", () => {
    expectLacks(`${PLUGIN}/README.md`, ["build-task-explore", "six build-task"]);

    expectHas(`${PLUGIN}/README.md`, ["plan.workflow.js", "implement.workflow.js", "ship.workflow.js", "planner.md", "ci-fixer.md"]);

    expectLacks(`${PLUGIN}/README.md`, ["references/"]);

    expectHas(SPEC_REF, ["input of the plan script"]);
  });

  test("tool hints: scripts append graphmind hints only when the skill detected the tool; the jev-api hints are always on", () => {
    for (const n of ["design", "implement", "ship"]) {
      expectHas(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["const gmHint = (purpose, project) =>", "GRAPHMIND_AVAILABLE=true requires a non-empty absolute REPO_PATH"]);
    }

    for (const n of ["plan", "ship"]) {
      expectHas(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["mcp__plugin_jev-api_jev__request"]);

      expectLacks(`${WORKFLOWS}/build-task-${n}.workflow.js`, ["JEV_AVAILABLE", "USE_JEV"]);
    }

    expectHas(`${WORKFLOWS}/build-task-plan.workflow.js`, ["const JEV_HINT = `\\nHint: jev-api may be available.", "${JEV_HINT}Return structured output"]);

    expectHas(`${WORKFLOWS}/build-task-ship.workflow.js`, ["const jevHint = ` Hint: jev-api may be available."]);

    expectLacks(`${SKILL}/SKILL.md`, ["JEV_AVAILABLE", "ENV.jevApi"]);
  });
});

describe("removed review engine", () => {
  test("changes-audit, both review workflows, review.md and the three review agents are not shipped", () => {
    for (const p of [`${PLUGIN}/skills/changes-audit`, `${WORKFLOWS}/changes-review.workflow.js`, `${WORKFLOWS}/build-task-review.workflow.js`, `${BT_WF}/review.md`, `${AGENTS}/review-finder.md`, `${AGENTS}/review-verifier.md`, `${AGENTS}/fix-applier.md`]) {
      expect(existsSync(abs(p))).toBe(false);
    }
  });
});

describe("explore lens check documentation", () => {
  test("design.md documents the explore phases, the explore-scribe agent and the lens pairs, no size floor", () => {
    const F = DESIGN_REF;

    expectHas(F, ["`taskflow:explore-scribe`", "`## Lens: <name>`", "`_End of lens: <name>_`", "| `Scout`", "| `Explore`", "| `Scribe`", "never by re-running this script's Design stage", "with the Write tool", "(Read, Write, `ToolSearch` and `mcp__taskflow__check-file`)", "a tool answer is final"]);

    expectLacks(F, ["90%", "wc -c", "Recorded project knowledge", "No plugin agent dependency", "(and spec)", "`graphmind memory`"]);
  });
});

describe("spec-task and plan-task documentation", () => {
  test("README, developer notes, workflow rule describe the two internal skills", () => {
    expectHas(`${PLUGIN}/README.md`, ["| `spec-task`", "| `plan-task`", "spec-task/", "plan-task/", "implement.md  ship.md", "| `design-task`", "design-task/"]);

    expectLacks(`${PLUGIN}/README.md`, ["explore.md  design.md"]);
  });
});

describe("review-task stage script", () => {
  const F = `${WORKFLOWS}/review-task-stages.workflow.js`;
  const REF = `${REVIEW_TASK}/workflows/review.md`;
  const PROMPTS = ["simplifyPrompt = () =>", "codeReviewPrompt = () =>", "ponytailPrompt = () =>", "chislePrompt = () =>", "coderabbitPrompt = () =>", "organizePrompt = (raw) =>", "specCheckPrompt = (batch, simplifyCommit) =>", "fixerPrompt = (findings) =>", "rereviewPrompt = (findings, pre) =>"];

  test("parses as an async function body; meta, args guards, MODELS aliases, the four phases and the jobs", () => {
    expect(nonEmpty(F)).toBe(true);
    expect(() => parsesAsAsyncBody(read(F))).not.toThrow();

    expectHas(F, ["export const meta = {", "name: \"review-task-stages\"", "function decodeArgs", "args global is ", "decodeArgs([\"MODE\", \"BASE\", \"BRANCH\", \"LEVEL\", \"ENV\", \"REPO_PATH\"], { SPEC_PATH: \"\", FINDINGS: [] })", "stage: \"args\"", NO_NARRATION_CONST, "simplifier: \"sonnet\"", "codeReviewer: \"opus\"", "ponytail: \"sonnet\"", "chisle: \"sonnet\"", "chisle:chisle-review", "coderabbitReviewer: \"haiku\"", "organizer: \"opus\"", "specChecker: \"sonnet\"", "fixer: \"sonnet\"", "rereviewer: \"opus\"", "parallel(", "MODE", "\"simplify\"", "\"code-review\"", "ponytail:ponytail-review", "coderabbit review --agent --committed --base", "agentType: \"taskflow:branch-reviewer\"", "phase(\"Simplify\")", "phase(\"Review\")", "phase(\"Organize\")", "phase(\"Fix\")", "Simplify branch changes", "Apply review fixes", "const MAX_FIX_ROUNDS = 2;", "const SPEC_BATCH = 8;", "report findings only; apply no fix, spend no CodeRabbit credits", "severity: { enum: [\"critical\", \"major\", \"minor\", \"trivial\"] }", "verdict: { enum: [\"fix\", \"dismiss\"] }", "a review job modified the working tree: ", "spec check failed", "simplifySpecConflict", "specFindings", "status: \"complete\""]);

    for (const p of PROMPTS) {
      expect(followedBy(p, "`${NO_NARRATION}", F)).toBe(true);
    }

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
    expect(call).toBeGreaterThan(src.indexOf("if (!r.treeClean)", org));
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

    expect([...read(F).matchAll(/Skill execution completed/g)].length).toBeGreaterThanOrEqual(4);
    expect(read(F)).not.toMatch(/codeReviewOpts[^\n]*schema/);
  });

  test("parseReview and codeReview behave: fenced and plain ok, fail-closed parse, one re-dispatch, no schema", async () => {
    const src = read(F);
    const body = src.slice(src.indexOf("function parseReview"), src.indexOf("const unresolvedOf"));

    expect(body).not.toContain("schema");

    const load = (answers: Array<unknown>) => {
      const calls: Array<unknown> = [];

      const agent = async (_p: string, o: unknown) => {
        calls.push(o);

        return answers.shift();
      };

      const fns: {
        parseReview: (t: unknown) => { status: string; reason: string; findings: Array<unknown> } | null;
        codeReview: (p: string) => Promise<{ status: string; reason: string; findings: Array<unknown> }>;
      } = runInNewContext(`${body}; ({ parseReview, codeReview })`, { agent, MODELS: { codeReviewer: "opus" } });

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

    const { organizeBranchError }: {
      organizeBranchError: (r: { branch: string; head: string; tip: string }, branch: string) => string;
    } = runInNewContext(`${body}; ({ organizeBranchError })`, {});

    const B = "feature/x";

    expect(organizeBranchError({ branch: B, head: "a1", tip: "a1" }, B)).toBe("");
    expect(organizeBranchError({ branch: B, head: "b2", tip: "a1" }, B)).toBe("");
    expect(organizeBranchError({ branch: "", head: "a1", tip: "a1" }, B)).toBe("");

    const other = organizeBranchError({ branch: "other", head: "a1", tip: "a1" }, B);

    expect(other).toContain(B);
    expect(other).toContain("other");

    const away = organizeBranchError({ branch: "", head: "b2", tip: "a1" }, B);

    expect(away).toContain(B);
    expect(away).toContain("b2");
    expect(organizeBranchError({ branch: "", head: "", tip: "" }, B)).not.toBe("");
    expect(organizeBranchError({ branch: "", head: "a1", tip: "" }, B)).not.toBe("");
  });

  test("commitOf and simplifyOf: only a trimmed <hash> <subject> counts as a commit; committed without one is failed", () => {
    const src = read(F);

    expect(src.indexOf("const COMMIT_RE")).toBeGreaterThan(src.indexOf("const unresolvedOf"));
    expect(src.indexOf("const counts =")).toBeGreaterThan(src.indexOf("const COMMIT_RE"));

    const body = src.slice(src.indexOf("const COMMIT_RE"), src.indexOf("const counts ="));

    type Simplify = { status: string; commit: string; summary: string; error: string; unverified?: boolean };

    const fns: {
      commitOf: (v: unknown) => { kind: string; commit: string };
      simplifyOf: (s: Simplify) => Simplify;
    } = runInNewContext(`${body}; ({ commitOf, simplifyOf })`, {});

    const commitOf = (v: unknown) => ({ ...fns.commitOf(v) });
    const simplifyOf = (s: Simplify) => ({ ...fns.simplifyOf(s) });

    expect(commitOf("\"\"")).toEqual({ kind: "bad", commit: "" });
    expect(commitOf("placeholder")).toEqual({ kind: "bad", commit: "" });

    for (const v of ["", "  ", undefined]) {
      expect(commitOf(v)).toEqual({ kind: "none", commit: "" });
    }

    expect(commitOf("abc1234 subject")).toEqual({ kind: "ok", commit: "abc1234 subject" });
    expect(commitOf(" abc1234 Fix x \n")).toEqual({ kind: "ok", commit: "abc1234 Fix x" });

    for (const v of ["abc123 short", "ABC1234 upper", "abc1234"]) {
      expect(commitOf(v).kind).toBe("bad");
    }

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
      String.raw`const COMMIT_RE = /^[0-9a-f]{7,64} \S/;`,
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
      "ENV       — the get-environment object { graphmind, ponytail, coderabbit, chisle }",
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
  });

  test("the docs describe the schema-less code-review job with its one re-dispatch", () => {
    expectHas(`${REVIEW_TASK}/workflows/review.md`, ["one re-dispatch", "returned no parsable report after its one re-dispatch", "without a schema"]);
  });

  test("package.json lists both new files under pluginBuild.assets", () => {
    const assets: Array<string> = JSON.parse(read("taskflow/package.json")).pluginBuild.assets;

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

const job = (cause: unknown, causeProbability: unknown) => ({ name: "j", cause, causeProbability });
const flaky = (p: unknown) => job("flaky-infra", p);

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

    expect(body).not.toContain("agent(");

    const fns: { rerunSignal: (jobs: unknown, tried: unknown) => boolean } = runInNewContext(`${body}; ({ rerunSignal })`, {});
    const signal = (jobs: unknown, tried: unknown): boolean => Boolean(fns.rerunSignal(jobs, tried));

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

    for (const [, jobs, tried, want] of cases) {
      expect(signal(jobs, tried)).toBe(want);
    }
  });
});

describe("jev-api hints: agents and ship usage doc (taskflow 3.5.9)", () => {
  test("ci-monitor.md records cause and causeProbability only from jev-api's answer and carries no number", () => {
    const F = `${AGENTS}/ci-monitor.md`;

    expectHas(F, ["causeProbability", "never from your own judgment", "failedJobs [{name, reason, logExcerpt, rerunId, cause?, causeProbability?}]", "the orchestrating workflow re-dispatches you", "tools: [\"Bash\", \"ToolSearch\", \"mcp__plugin_jev-api_jev__request\"]"]);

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

const LSP_AGENTS_DIR = "taskflow/assets/agents";
const LSP_GRAPHMIND = "\"mcp__graphmind__gm_search\", \"mcp__graphmind__gm_outline\", \"mcp__graphmind__gm_fn\", \"mcp__graphmind__gm_deps\"";

const LSP_AGENT_ROWS: Array<[string, string]> = [
  ["designer", `tools: ["Read", "Write", "Grep", "Glob", "ToolSearch", "LSP", ${LSP_GRAPHMIND}]`],
  ["design-reviewer", `tools: ["Read", "Grep", "Glob", "Bash", "ToolSearch", "LSP", ${LSP_GRAPHMIND}]`],
  ["planner", `tools: ["Read", "Write", "Grep", "Glob", "ToolSearch", "LSP", ${LSP_GRAPHMIND}, "mcp__plugin_jev-api_jev__request"]`],
  ["branch-reviewer", `tools: ["Read", "Grep", "Glob", "Bash", "Skill", "ToolSearch", "LSP", ${LSP_GRAPHMIND}]`],
];

const LSP_HINT = "When the LSP tool is available (`ToolSearch(query: \"select:LSP\")` returns its schema) and a language server covers the file, prefer it for go-to-definition, find-references and hover types over broad Grep; fall back to Grep/Read when it errors or returns nothing.";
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

      expect(at).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThan(call);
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

describe("get-environment as the one availability probe (taskflow 3.7.0)", () => {
  test("build-task, design-task and plan-task read graphmind from get-environment, never with their own probes, and read no jevApi flag", () => {
    for (const f of [`${SKILL}/SKILL.md`, `${DESIGN_TASK}/SKILL.md`, `${PLAN_TASK}/SKILL.md`]) {
      expect(read(f)).toMatch(/^allowed-tools:.*"mcp__taskflow__get-environment"/m);

      expectHas(f, ["select:mcp__taskflow__get-environment", "ENV.graphmind === true", "not a JSON object"]);

      expectLacks(f, ["graphmind which", "select:mcp__plugin_jev-api_jev__request", "select:mcp__graphmind__gm_search\")", "ENV.jevApi", "JEV_AVAILABLE"]);
    }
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
  test("README, developer notes, workflow rule record the 3.7.0 changes", () => {
    expectHas(`${PLUGIN}/README.md`, ["The answer is cached for the session", "`chisle` (the chisle plugin is enabled in the same settings)", "ponytail-review, chisle-review and the CodeRabbit CLI", "plus the optional ponytail, chisle and CodeRabbit jobs"]);
  });
});

describe("jev-api 0.8 tool name and permissions (taskflow 3.7.4)", () => {
  test("README gives the permissions.allow entry for jev hints in headless and dispatch-task runs", () => {
    expectHas(`${PLUGIN}/README.md`, ["\"permissions\": { \"allow\": [\"mcp__plugin_jev-api_jev__request\"] }", "means no hint"]);
  });

  test("the agents and the hint texts name the new tool", () => {
    expectHas(`${AGENTS}/planner.md`, ["\"mcp__plugin_jev-api_jev__request\"]"]);

    expectHas(`${WORKFLOWS}/build-task-plan.workflow.js`, ["select:mcp__plugin_jev-api_jev__request"]);

    expectHas(`${WORKFLOWS}/build-task-ship.workflow.js`, ["select:mcp__plugin_jev-api_jev__request"]);
  });
});

describe("jev-api as a declared dependency (taskflow 3.8.0)", () => {
  test("package.json declares jev-api as the only claudePlugin entry, without userConfig", () => {
    const pkg: { claudePlugin: object } = JSON.parse(read("taskflow/package.json"));

    expect(pkg.claudePlugin).toEqual({ dependencies: ["jev-api"] });
  });
});

describe("jev-api hints always on (taskflow 3.8.0)", () => {
  test("README and developer notes describe jev-api as a declared dependency and get-environment without jevApi", () => {
    expectHas(`${PLUGIN}/README.md`, ["taskflow declares jev-api as a plugin dependency", "jev-api 0.8.0 or later", "a graphmind tool that appears or disappears", "lose their graphmind hints"]);

    expectLacks(`${PLUGIN}/README.md`, ["six booleans", "`jevApi`", "a jev-api or graphmind tool", "graphmind and jev-api hints"]);

    expectHas(DEV_NOTES, ["`claudePlugin` in `package.json` holds only `dependencies: [\"jev-api\"]`", "the jev-api hints (planner complexity, ci-monitor failure cause) are always appended", "compaction and graphmind listing"]);

    expectLacks(DEV_NOTES, ["JEV_AVAILABLE", "jev-api/graphmind listing", "is `{}`, deliberately"]);
  });

  test("the usage references carry no JEV_AVAILABLE arg or jevApi flag and describe the always-on hints", () => {
    for (const f of [PLAN_REF, `${BT_WF}/ship.md`, `${REVIEW_TASK}/workflows/review.md`, `${WORKFLOWS}/review-task-stages.workflow.js`, `${WORKFLOWS}/build-task-plan.workflow.js`]) {
      expectLacks(f, ["JEV_AVAILABLE", "jevApi"]);
    }

    expectHas(PLAN_REF, ["The planner prompt always carries the jev-api complexity hint"]);

    expectHas(`${BT_WF}/ship.md`, ["The ci-monitor prompt always carries the jev-api hint"]);

    expectHas(`${REVIEW_TASK}/workflows/review.md`, ["`{graphmind, ponytail, coderabbit, chisle}`"]);
  });

  test("the rendered planner prompt carries the jev-api hint without any JEV_AVAILABLE arg, right before Return structured output", () => {
    const src = read(`${WORKFLOWS}/build-task-plan.workflow.js`);
    const start = src.indexOf("const JEV_HINT = ");
    const end = src.indexOf("const planCheckerPrompt = ");

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);

    const fns: { plannerPrompt: (revision: string) => string } = runInNewContext(`${src.slice(start, end)}; ({ plannerPrompt })`, { SPEC_PATH: "/s/spec.md", PLAN_PATH: "/s/plan.md", USE_GRAPHMIND: false, REPO: "" });

    for (const revision of ["", "the findings"]) {
      const prompt = fns.plannerPrompt(revision);

      expect(prompt).toContain("\nHint: jev-api may be available. To rate a task's complexity, load it with ToolSearch(query: \"select:mcp__plugin_jev-api_jev__request\")");
      expect(prompt).toContain("judge it yourself.\nReturn structured output: status, the '## Global Constraints' section verbatim");
      expect(prompt.indexOf("Hint: jev-api may be available.")).toBeLessThan(prompt.indexOf("Return structured output"));
      expect(prompt.startsWith("Spec to plan: /s/spec.md\nPlan file to write (create/overwrite): /s/plan.md\n")).toBe(true);
    }
  });

  test("the ci-monitor hint evaluates to the jev-api hint without any JEV_AVAILABLE arg and is appended to the ci-monitor prompt", () => {
    const F = `${WORKFLOWS}/build-task-ship.workflow.js`;
    const src = read(F);
    const start = src.indexOf("const jevHint = ");
    const end = src.indexOf("const gmHint = ");

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);

    const fns: { jevHint: string } = runInNewContext(`${src.slice(start, end)}; ({ jevHint })`, {});

    expect(fns.jevHint.startsWith(" Hint: jev-api may be available. To sort a failing job into flaky-infra or code-caused, load it with ToolSearch(query: \"select:mcp__plugin_jev-api_jev__request\")")).toBe(true);
    expect(fns.jevHint.endsWith("when ToolSearch finds no schema for the tool, or jev-api is refused, fails or answers something else, omit both fields.")).toBe(true);

    expectHas(F, ["+ jevHint\n          + \" Structured output only.\""]);
  });
});

describe("explorers recall project memory themselves (taskflow 3.8.0)", () => {
  const F = `${WORKFLOWS}/build-task-design.workflow.js`;

  test("the design script runs no separate memory job and builds lenses from the explorer reports only", () => {
    expectLacks(F, ["graphmindRecallPrompt", "MEMORY_LENS", "graphmind memory", "recallTask", "recalled", "memory recall", "project-memory recall"]);

    expectHas(F, ["const exploreOuts = await parallel(subsystems.map((s) => () => agent(pickPrompt(s), exploreOpts(s))));", "{ title: \"Explore\", detail: \"One read-only explorer per lens\" }"]);
  });

  test("each graphmind explorer loads gm_memory_search and reports the memory of its own lens", () => {
    const src = read(F);
    const start = src.indexOf("const graphmindExplorePrompt = (s) =>");
    const end = src.indexOf("// Returns null when the exploration file was written intact");

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);

    const fns: { graphmindExplorePrompt: (s: { name: string; focus: string }) => string } = runInNewContext(`${src.slice(start, end)}; ({ graphmindExplorePrompt })`, { NO_NARRATION: "NN", TASK: "the task", REPO: "/repo" });
    const prompt = fns.graphmindExplorePrompt({ name: "hooks", focus: "the hook module" });

    expect(prompt.startsWith("NN\n\nYou are a read-only codebase explorer")).toBe(true);
    expect(prompt).toContain("ToolSearch(query: \"select:mcp__graphmind__gm_search,mcp__graphmind__gm_outline,mcp__graphmind__gm_fn,mcp__graphmind__gm_deps,mcp__graphmind__gm_memory_search\")");
    expect(prompt).toContain("5. Project memory: call mcp__graphmind__gm_memory_search with project: \"/repo\" and ENGLISH keywords for your lens, at most 2 calls.");
    expect(prompt).toContain("under a `Project memory` heading at the end of your report; leave the heading out when none is relevant or the tool errors.");
    expect(prompt).toContain("6. graphmind does not cover git history");
    expect(prompt).not.toContain("recalled once for all explorers");
    expect(prompt).not.toContain("do not search it yourself");
    expect(prompt.indexOf("4. The graph does not cover")).toBeLessThan(prompt.indexOf("5. Project memory: call"));
    expect(prompt.trimEnd().endsWith("Structured output only.")).toBe(true);
  });

  test("design.md, the workflow rule and the developer notes describe per-lens memory", () => {
    expectHas(DESIGN_REF, ["each explorer also searches project memory for its lens"]);

    expectLacks(DESIGN_REF, ["`graphmind memory`", "memory recall", "memory-recall"]);

    expectHas(WF_RULE, ["there is no separate memory job"]);

    expectLacks(WF_RULE, ["graphmindRecallPrompt", "graphmind memory"]);

    expectHas(DEV_NOTES, ["The explore file holds only explorer reports"]);

    expectLacks(DEV_NOTES, ["memory-recall"]);
  });
});

describe("spec-conformant simplify (taskflow 3.8.0)", () => {
  const F = `${WORKFLOWS}/review-task-stages.workflow.js`;

  const render = (specPath: string): string => {
    const src = read(F);
    const start = src.indexOf("const simplifyPrompt = () =>");
    const end = src.indexOf("// no schema: a schema'd fork");

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);

    const fns: { simplifyPrompt: () => string } = runInNewContext(`${src.slice(start, end)}; ({ simplifyPrompt })`, { NO_NARRATION: "NN", BRANCH: "feat", REPO_PATH: "/repo", BASE: "main", SPEC_PATH: specPath, BASH_SHAPE_HINT: "HINT" });

    return fns.simplifyPrompt();
  };

  test("without a spec the simplify prompt is the old text, byte for byte", () => {
    const legacy = [
      "NN",
      "",
      "You run the Simplify stage of a branch review on branch feat in /repo.",
      "1. Run Skill(skill: \"simplify\", args: \"the changes of git diff main...HEAD on branch feat\") and follow it to its end. Never ask the user: where it would ask, take the conservative choice (change less) and say so in summary.",
      "2. Run `git status --porcelain`. Non-empty → `git add -A`, then `git commit -m \"Simplify branch changes\"` (no Co-Authored-By trailer, no \"Generated with\" footer). Never reset, stash or check out anything.",
      "3. Answer status \"committed\" with commit = the output of `git log -1 --format=\"%h %s\"`; \"unchanged\" when there was nothing to commit (commit \"\"); \"failed\" when the skill was unavailable or errored, returned only a completion message such as \"Skill execution completed\" without a result, or the commit failed (error = the reason, or git's output verbatim). A failed answer still carries commit = the output of `git log -1 --format=\"%h %s\"` when step 2 made a commit, and \"\" when no commit was made or the commit itself failed. summary: what simplify changed, briefly. error is \"\" unless failed.",
      "4. dirty: the paths `git status --porcelain` still lists after step 2 ([] when the tree is clean). Leave a failed run's edits in the tree.",
      "HINT",
    ].join("\n");

    expect(render("")).toBe(legacy);
  });

  test("with a spec the job reads it, undoes every spec-contradicting edit before the commit, and renumbers the later steps", () => {
    const p = render("/tmp/spec.md");

    expect(p).toContain("\n2. Read the spec at /tmp/spec.md, then run `git status --porcelain` and `git diff HEAD` (the simplify edits, not yet committed: untracked and staged ones included). For each edit decide: does it change behaviour, an interface or a structure that the spec decided? Undo every such edit in the working tree with Edit or Write, restoring only that edit's lines to their `HEAD` content (`git show HEAD:<path>`); restore a whole file only when every simplify edit in it contradicts the spec; delete a file the skill created only for such an edit. Keep every other edit. Never reset, stash or check out anything. Then run `git status --porcelain` and `git diff HEAD` again and confirm none of the undone edits remain.");
    expect(p).toContain("When the spec cannot be read, undo every simplify edit the same way (nothing can be checked against it), commit nothing and answer \"failed\" with the reason.");
    expect(p).toContain("restoring only that edit's lines to their `HEAD` content");
    expect(p).toContain("restore a whole file only when every simplify edit in it contradicts the spec");
    expect(p).toContain("\n3. Run `git status --porcelain`. Non-empty → `git add -A`, then `git commit -m \"Simplify branch changes\"`");
    expect(p).toContain("\n4. Answer status \"committed\"");
    expect(p).toContain("\"unchanged\" when there was nothing to commit, also when step 2 undid every edit (commit \"\")");
    expect(p).toContain("when step 3 made a commit");
    expect(p).toContain("summary: what simplify changed, briefly; per edit undone in step 2, its file and the quoted spec decision. error is \"\" unless failed.");
    expect(p).toContain("\n5. dirty: the paths `git status --porcelain` still lists after step 3");
    expect(p.indexOf("2. Read the spec at")).toBeLessThan(p.indexOf("3. Run `git status --porcelain`"));
    expect(p.startsWith("NN\n\n")).toBe(true);
    expect(p.endsWith("\nHINT")).toBe(true);
  });

  test("the script keeps the commit subject, no retry and the post-hoc spec check; the docs describe the spec step", () => {
    expectHas(F, ["Undo every such edit", "Simplify branch changes", "MODELS.simplifier }, false)", "const sc = await specCheck(toFix, simplifyCommit);"]);

    expectLacks(F, ["git reset", "git stash", "git checkout"]);

    expectHas(`${REVIEW_TASK}/workflows/review.md`, ["it first undoes every simplify edit that contradicts a spec decision"]);

    expectHas(`${REVIEW_TASK}/SKILL.md`, ["the simplify job already undid every simplify edit that contradicts a spec decision"]);
  });
});
