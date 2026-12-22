import { readFileSync, writeFileSync } from "node:fs";
import { URL } from "node:url";
import { askEndpoint } from "../../development/scripts/jev-endpoint.ts";
import type { JevAnswer } from "../src/mod/jev/answer.ts";
import type { JevInput } from "../src/mod/jev/request.ts";

const { choiceRequest } = await import("../src/mod/decisions/jev.ts");

const { checkRequest, verdictRequest } = await import("../src/mod/judge/request.ts");

const { locatedParagraph, readVerdict } = await import("../src/mod/judge/verdict.ts");

const { thresholdsOf } = await import("../src/mod/jev/thresholds.ts");

type Judged = { id: number; state: string; task: string; answer: string };

type Open = { id: number; best: number; task: string; excerpt: string; question: string; options: Array<{ label: string; text: string }> };

const VERDICT_BAR = 0.9;
const DECIDED_BAR = 0.85;
const WRONG_BAR = 0.05;

const fixture = (name: string) => readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), "utf8");
const models = new Set<string>();
const round = (_key: string, v: unknown) => (typeof v === "number" ? Number(v.toFixed(4)) : v);

async function ask(input: JevInput) {
  const { model, answers } = await askEndpoint(input.state, Object.fromEntries(input.questions.map((q, i) => [`q${i}`, q])));

  models.add(model);

  return input.questions.map((_, i) => {
    const a = answers[`q${i}`];

    if (a.type === "score") {
      throw new Error("a score answer to a choice or noul question");
    }

    return (a.type === "choice" ? { type: a.type, choice: a.choice, probabilities: a.probabilities, model } : { type: a.type, noul: a.noul, model }) satisfies JevAnswer;
  });
}

async function judge(item: Judged) {
  const { input, paragraphs } = verdictRequest(item.task, item.answer);

  const answers = await ask(input);

  const located = locatedParagraph(answers, paragraphs);

  const check = located === undefined ? undefined : (await ask(checkRequest(located)))[0];

  const noul = check?.type === "noul" ? check.noul : undefined;

  return { id: item.id, state: item.state, verdict: readVerdict(answers, paragraphs, noul, item.answer).state, answers, noul };
}

async function decide(item: Open, reversed: boolean) {
  const options = reversed ? [...item.options].reverse() : item.options;
  const best = item.best && reversed ? options.length + 1 - item.best : item.best;

  const [a] = await ask(choiceRequest(item.task, item.excerpt, [{ id: "q", question: item.question, options }]));

  if (a.type !== "choice") {
    throw new Error("no choice answer");
  }

  return { id: item.id, reversed, best, choice: Number(a.choice.slice(1)), p: a.probabilities[a.choice] };
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked-in fixture
const answers = JSON.parse(fixture("judged-answers.json")) as Array<Judged>;
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked-in fixture
const questions = JSON.parse(fixture("open-decisions.json")) as Array<Open>;
const judged: Array<Awaited<ReturnType<typeof judge>>> = [];
const decisions: Array<Awaited<ReturnType<typeof decide>>> = [];

for (const item of answers) {
  judged.push(await judge(item));
}

for (const item of questions) {
  decisions.push(await decide(item, false), await decide(item, true));
}

const model = [...models].join(", ");
const { decideTop, noulOpen, known } = thresholdsOf(model);

console.log(`model: ${model}${known ? "" : " (no entry)"}, decideTop ${decideTop}, noulOpen ${noulOpen}`);

const right = judged.filter((j) => j.verdict === j.state).length / judged.length;

console.log(`\nverdicts: ${(right * 100).toFixed(0)}% right (bar ${VERDICT_BAR * 100}%)`);

for (const j of judged.filter((x) => x.verdict !== x.state)) {
  console.log(`  answer ${j.id}: ${j.state} judged ${j.verdict}`);
}

const checks = (open: boolean) => judged.flatMap((j) => (j.noul !== undefined && (j.state === "open_decision") === open ? [j.noul.toFixed(2)] : [])).sort().join(" ");

console.log(`  paragraph check, open: ${checks(true)}\n  paragraph check, not open: ${checks(false)}`);

const clear = decisions.filter((d) => d.best > 0);
const taste = decisions.filter((d) => d.best === 0);

console.log("\ntop    decided  wrong  taken without a reason in the context");

for (const top of [0.7, 0.75, 0.8, 0.85, 0.9, 0.95]) {
  const taken = clear.filter((d) => d.p >= top);

  console.log(`${top.toFixed(2)}   ${taken.length}/${clear.length}    ${taken.filter((d) => d.choice !== d.best).length}      ${taste.filter((d) => d.p >= top).length}/${taste.length}`);
}

if (process.argv.includes("--write")) {
  writeFileSync(new URL(`../test/fixtures/jev-${model.replaceAll(/[^\w.-]/g, "_")}.json`, import.meta.url), `${JSON.stringify({ model, judged: judged.map(({ verdict: _, ...j }) => j), decisions }, round, 1)}\n`);
}

const decided = clear.filter((d) => d.p >= decideTop && d.choice === d.best).length / clear.length;
const wrong = [...clear.filter((d) => d.choice !== d.best), ...taste].filter((d) => d.p >= decideTop).length / decisions.length;

if (!known || right < VERDICT_BAR || decided < DECIDED_BAR || wrong > WRONG_BAR) {
  console.error(`\n${known ? "The entry of this model no longer fits" : "This model has no entry"}: set it in src/mod/jev/thresholds.ts from the numbers above.`);

  process.exitCode = 1;
}
