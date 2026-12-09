import { readFileSync, writeFileSync } from "node:fs";
import { URL } from "node:url";
import { endpoint } from "../../jev-api/src/mcp/provider.ts";
import { stepEffortQuestion } from "../src/hooks/effort-questions.ts";
import { EFFORT_CUTS, effortLevel } from "../src/hooks/effort.ts";

type Delta = { id: number; label: number; request: string; delta: Array<unknown> };

type Row = { id: number; label: number; scores: Array<number> };

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined) ?? fallback;
const RUNS = Number(flag("--runs", "5"));
const OUT = new URL(flag("--out", "../test/fixtures/step-effort-scores.json"), import.meta.url);
const SESSION_EFFORT = "medium";
const CONCURRENCY = 4;

const trim = (name: string) => process.env[name]?.trim() || undefined;
const env = { key: trim("TYPESAFE_API_KEY"), base: trim("TYPESAFE_BASE_URL"), jevUrl: trim("JEV_URL"), model: trim("TYPESAFE_DEFAULT_MODEL") };
const isDelta = (v: unknown): v is Delta => typeof v === "object" && v !== null && "id" in v && typeof v.id === "number" && "label" in v && typeof v.label === "number" && "request" in v && typeof v.request === "string" && "delta" in v && Array.isArray(v.delta);
const rawDeltas: unknown = JSON.parse(readFileSync(new URL("../test/fixtures/step-deltas.json", import.meta.url), "utf8"));
const deltas = Array.isArray(rawDeltas) ? rawDeltas.filter(isDelta) : [];

async function scoreOnce(d: Delta) {
  const state = JSON.stringify({ request: d.request, effort: SESSION_EFFORT, delta: d.delta });

  const target = endpoint(env.jevUrl, env.base);

  if (!target.ok) {
    throw new Error(target.error);
  }

  const url = target.url;
  const headers = new Headers({ "Content-Type": "application/json" });

  if (env.key && url.startsWith("https:")) {
    headers.set("Authorization", `Bearer ${env.key}`);
  }

  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ model: env.model ?? "jev-latest", state, questions: { q0: stepEffortQuestion } }), signal: AbortSignal.timeout(30_000) });

  const text = await res.text();

  if (!res.ok) {
    throw new Error(`delta ${d.id}: HTTP ${res.status} ${text.slice(0, 200)}`);
  }

  const parsed: unknown = JSON.parse(text);
  const answers = typeof parsed === "object" && parsed !== null && "answers" in parsed ? parsed.answers : undefined;
  const answer = typeof answers === "object" && answers !== null && "q0" in answers ? answers.q0 : undefined;
  const score = typeof answer === "object" && answer !== null && "score" in answer ? answer.score : undefined;

  if (typeof score !== "number") {
    throw new Error(`delta ${d.id}: no score in the answer`);
  }

  return score;
}

const jobs = deltas.flatMap((d) => Array.from({ length: RUNS }, () => d));
const rows = new Map<number, Row>(deltas.map((d) => [d.id, { id: d.id, label: d.label, scores: [] }]));
let next = 0;

await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (next < jobs.length) {
    const d = jobs[next++];

    rows.get(d.id)?.scores.push(await scoreOnce(d));
  }
}));

const result = [...rows.values()];

writeFileSync(OUT, JSON.stringify({ runs: RUNS, question: stepEffortQuestion.instructions, rows: result }, null, 1) + "\n");

const mean = (xs: Array<number>) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: Array<number>) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));
const byLabel = (l: number) => result.filter((r) => r.label === l).flatMap((r) => r.scores);
const labels = [...new Set(deltas.map((d) => d.label))].sort((a, b) => a - b);

console.log("label  n   mean  sd    min   max");

for (const l of labels) {
  const xs = byLabel(l);

  console.log(`${l}      ${xs.length}  ${mean(xs).toFixed(2)}  ${sd(xs).toFixed(2)}  ${Math.min(...xs).toFixed(2)}  ${Math.max(...xs).toFixed(2)}`);
}

console.log("\nrepeat spread per delta (max sd): " + Math.max(...result.map((r) => sd(r.scores))).toFixed(2));

const cutBetween = (lo: number, hi: number) => {
  const a = byLabel(lo);
  const b = byLabel(hi);
  let best = { cut: 0, accuracy: 0 };

  for (let c = 0; c <= 4; c += 0.05) {
    const accuracy = (a.filter((x) => x < c).length + b.filter((x) => x >= c).length) / (a.length + b.length);

    if (accuracy > best.accuracy + 1e-9) {
      best = { cut: Math.round(c * 100) / 100, accuracy };
    }
  }

  return best;
};

console.log("\nbest cut between neighbouring labels:");

const best: Array<number> = [];

for (let i = 0; i + 1 < labels.length; i++) {
  const c = cutBetween(labels[i], labels[i + 1]);

  best.push(c.cut);

  console.log(`  ${labels[i]}|${labels[i + 1]}: ${c.cut} (accuracy ${(c.accuracy * 100).toFixed(0)}%)`);
}

const levelAccuracy = (cuts: ReadonlyArray<number>) => {
  const level = (s: number) => cuts.filter((c) => s >= c).length;
  const all = result.flatMap((r) => r.scores.map((s) => (level(s) === r.label ? 1 : 0)));

  return all.reduce((a: number, b) => a + b, 0) / all.length;
};

console.log(`\nlevel accuracy with the step-0 cuts ${JSON.stringify(EFFORT_CUTS)}: ${(levelAccuracy(EFFORT_CUTS) * 100).toFixed(0)}%`);

console.log(`level accuracy with the cuts found above ${JSON.stringify(best)}: ${(levelAccuracy(best) * 100).toFixed(0)}%`);

console.log(`(effortLevel(1.05) = ${effortLevel(1.05).toFixed(2)})`);
