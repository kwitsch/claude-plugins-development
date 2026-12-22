import { readFileSync, writeFileSync } from "node:fs";
import { URL } from "node:url";
import { askEndpoint } from "../../development/scripts/jev-endpoint.ts";
import { parseInput } from "../src/mod/size/input.ts";
import { MIN_PROBABILITY, QUESTION, SIZES } from "../src/mod/size/question.ts";

type Item = { id: string | number; label: string; state: string };

type Question = { type: string; instructions: string; criteria?: unknown };

type Rated = { id: string | number; label: string; choice: string; p: number };

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const fixture = (name: string) => read(`../test/fixtures/${name}`);
const rank = (size: string) => (SIZES as ReadonlyArray<string>).indexOf(size);
const models = new Set<string>();
const round = (_key: string, v: unknown) => (typeof v === "number" ? Number(v.toFixed(4)) : v);

function stateOf(task: object) {
  const state = parseInput(task);

  if (typeof state !== "string") {
    throw new Error(state.error);
  }

  return state;
}

function hintQuestion(workflow: string) {
  const found = /questions = (\[\{"type": "choice".*?\}\}\])/.exec(read(`../assets/workflows/${workflow}`));

  if (!found) {
    throw new Error(`no jev-api question in ${workflow}`);
  }

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the shipped hint's own JSON
  return (JSON.parse(found[1]) as [Question])[0];
}

async function rate(items: ReadonlyArray<Item>, question: Question) {
  const rated: Array<Rated> = [];

  for (const { id, label, state } of items) {
    const { model, answers } = await askEndpoint(state, { q0: question });

    const a = answers["q0"];

    if (a.type !== "choice") {
      throw new Error(`no choice for ${id}`);
    }

    models.add(model);

    rated.push({ id, label, choice: a.choice, p: a.probabilities[a.choice] });
  }

  return rated;
}

function report(name: string, rated: ReadonlyArray<Rated>, bar: number, minAccepted: number, minExact: number) {
  console.log(`\n${name}\nbar   accepted  exact`);

  for (const b of [0.4, 0.5, 0.6, 0.7, 0.8]) {
    const taken = rated.filter((r) => r.p >= b);

    console.log(`${b.toFixed(2)}  ${taken.length}/${rated.length}     ${taken.filter((r) => r.choice === r.label).length}${b === bar ? "  <- shipped" : ""}`);
  }

  const accepted = rated.filter((r) => r.p >= bar);
  const exact = accepted.filter((r) => r.choice === r.label).length / accepted.length;

  return accepted.length / rated.length >= minAccepted && exact >= minExact;
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked-in fixture
const sizes = (JSON.parse(fixture("size-tasks.json")) as Array<{ id: string; label: string; task: string; subsystems: Array<string> }>).map((t) => ({ id: t.id, label: t.label, state: stateOf(t) }));
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked-in fixture
const complexity = JSON.parse(fixture("complexity-tasks.json")) as Array<Item>;
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked-in fixture
const logs = (JSON.parse(fixture("ci-logs.json")) as Array<{ id: number; label: string; log: string }>).map((l) => ({ id: l.id, label: l.label, state: l.log }));

const size = await rate(sizes, QUESTION);

const planner = await rate(complexity, hintQuestion("build-task-plan.workflow.js"));

const cause = await rate(logs, hintQuestion("build-task-ship.workflow.js"));

const model = [...models].join(", ");

console.log(`model: ${model}`);

const fits = [
  report("size", size, MIN_PROBABILITY, 0.75, 0.8),
  report("planner complexity", planner, 0.5, 0.9, 0.9),
  report("CI failure cause", cause, 0.7, 0.9, 0.9),
];

const undersized = size.filter((r) => r.p >= MIN_PROBABILITY && rank(r.choice) < rank(r.label));

console.log(`\nundersized at the shipped bar: ${undersized.length}`);

if (process.argv.includes("--write")) {
  writeFileSync(new URL(`../test/fixtures/jev-${model.replaceAll(/[^\w.-]/g, "_")}.json`, import.meta.url), `${JSON.stringify({ model, size, planner, cause }, round, 1)}\n`);
}

if (fits.includes(false)) {
  console.error("\nA shipped bar no longer fits this model: give the model its own bar, as jevfort and decide do.");

  process.exitCode = 1;
}
