import { writeFileSync } from "node:fs";
import { URL } from "node:url";
import { profileOf } from "../src/mod/effort/profiles.ts";
import { measure } from "./calibrate-requests.ts";
import type { Scored } from "./calibrate-requests.ts";

const REQUEST_BAR = 0.83;
const STEP_BAR = 0.7;
const FOLDS = 6;

const levelOf = (score: number, cuts: ReadonlyArray<number>) => cuts.filter((c) => score >= c).length;
const share = (items: ReadonlyArray<Scored>, hit: (item: Scored) => boolean) => items.filter(hit).length / items.length;
const right = (cuts: ReadonlyArray<number>) => (item: Scored) => Math.min(levelOf(item.score, cuts), 3) === Math.min(item.label, 3);
const highest = (items: ReadonlyArray<Scored>, value: (item: Scored) => number) => Math.max(...items.map(value)).toFixed(3);
const round = (x: number) => Number(x.toFixed(4));
const percent = (x: number) => `${(x * 100).toFixed(0)}%`;

function bestCut(items: ReadonlyArray<Scored>, label: number) {
  const below = items.filter((x) => x.label === label);
  const above = items.filter((x) => x.label === label + 1);
  let best = { accuracy: -1, from: 0, to: 0 };

  for (let i = 0; i <= 400; i++) {
    const cut = i / 100;
    const accuracy = (share(below, (x) => x.score < cut) + share(above, (x) => x.score >= cut)) / 2;

    if (accuracy > best.accuracy + 1e-9) {
      best = { accuracy, from: cut, to: cut };
    } else if (Math.abs(accuracy - best.accuracy) <= 1e-9) {
      best.to = cut;
    }
  }

  return (best.from + best.to) / 2;
}

const fit = (items: ReadonlyArray<Scored>) => Array.from({ length: Math.max(...items.map((x) => x.label)) }, (_, label) => bestCut(items, label));

function heldOut(items: ReadonlyArray<Scored>) {
  let hits = 0;

  for (let fold = 0; fold < FOLDS; fold++) {
    const cuts = fit(items.filter((x) => x.id % FOLDS !== fold));

    hits += items.filter((x) => x.id % FOLDS === fold && right(cuts)(x)).length;
  }

  return hits / items.length;
}

function report(name: string, items: ReadonlyArray<Scored>, cuts: ReadonlyArray<number>, bar: number) {
  const shipped = share(items, right(cuts));
  const fitted = fit(items);

  console.log(`\n${name} (${items.length} answers)\n  shipped cuts ${JSON.stringify(cuts)}: ${percent(shipped)} (bar ${percent(bar)})`);

  console.log(`  best cuts    ${JSON.stringify(fitted.map((c) => Number(c.toFixed(2))))}: ${percent(share(items, right(fitted)))}, held out ${percent(heldOut(items))}`);

  return shipped >= bar;
}

function reportThresholds(items: ReadonlyArray<Scored>) {
  const main = items.filter((x) => x.kind === "main");
  const takes = main.filter((x) => x.pick !== "claude");

  console.log(`\nmechanical: highest medium or harder ${highest(items.filter((x) => x.label > 0), (x) => x.mechanical)}`);

  if (main.length) {
    console.log(`single_action: highest wrong pick ${highest(takes.filter((x) => x.pick !== x.action), (x) => x.single ?? 0)}`);

    for (const x of takes.filter((t) => t.pick === t.action)) {
      console.log(`  right pick: ${x.pick}: single ${x.single?.toFixed(3)}, p ${x.pickP?.toFixed(3)}`);
    }
  }
}

function writeFixture(model: string, items: ReadonlyArray<Scored>) {
  const rows = items.map((x) => `  ${JSON.stringify({ id: x.id, kind: x.kind, label: x.label, score: Number(x.score.toFixed(2)), confidence: round(x.confidence), mechanical: round(x.mechanical) })},`);

  writeFileSync(
    new URL(`../test/fixtures/effort-scores-${model.replaceAll(/[^\w.-]/g, "_")}.ts`, import.meta.url),
    `${
      [
        "/** One recorded answer: the prompt or delta, its request shape, its label (0 low .. 4 max) and what Jev answered. */",
        "export type Row = { id: number; kind: string; label: number; score: number; confidence: number; mechanical: number };",
        "",
        "/** The model that answered. */",
        `export const MODEL = ${JSON.stringify(model)};`,
        "",
        "/** The records, written by `scripts/calibrate.ts --write`. */",
        "export const ROWS: Array<Row> = [",
        ...rows,
        "];",
      ].join("\n")
    }\n`,
  );
}

const quick = process.argv.includes("--quick");
const write = process.argv.includes("--write");

if (quick && write) {
  throw new Error("--write needs the full measurement, not --quick");
}

const { model, items } = await measure(quick);

const { profile, note } = profileOf(model);

console.log(`model: ${model}${note}`);

const requestOk = report("request effort", items.filter((x) => x.kind !== "step"), profile.effortCuts, REQUEST_BAR);
const stepOk = report("step effort", items.filter((x) => x.kind === "step"), profile.stepCuts, STEP_BAR);

reportThresholds(items.filter((x) => x.kind !== "step"));

if (write) {
  writeFixture(model, items);
}

if (note || !requestOk || !stepOk) {
  console.error(`\n${note ? "This model has no entry" : "The entry of this model no longer fits"}: set it in src/mod/effort/profiles.ts from the best cuts above.`);

  process.exitCode = 1;
}
