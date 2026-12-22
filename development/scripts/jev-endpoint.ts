import { registerHooks } from "node:module";

type Choice = { type: "choice"; choice: string; probabilities: Record<string, number> };

type Noul = { type: "noul"; noul: number };

type Score = { type: "score"; score: number; confidence: number; probabilities: Record<string, number> };

type EndpointQuestion = { type: string; instructions: string; criteria?: unknown };

/** One answer of the endpoint. */
export type EndpointAnswer = Choice | Noul | Score;

registerHooks({ resolve: (specifier, context, next) => next(specifier.startsWith(".") && /\/src\//.test(context.parentURL ?? "") && !/node_modules/.test(context.parentURL ?? "") ? specifier.replace(/\.js$/, ".ts") : specifier, context) });

const { withMeanScores } = await import("../../jev-api/src/mcp/median-score.ts");

const trim = (name: string) => process.env[name]?.trim() || undefined;

/**
 * Asks the Jev endpoint that jev-api's environment variables name, for the calibration scripts. Importing this module
 * also lets Node load plugin sources, which import each other as `.js`, with a dynamic `import()`.
 *
 * @param state - The text the questions are about.
 * @param questions - The questions by id.
 * @returns The model that answered and the answers by id, scores as jev-api reports them.
 */
export async function askEndpoint<A = EndpointAnswer>(state: string, questions: Readonly<Record<string, EndpointQuestion>>) {
  const key = trim("TYPESAFE_API_KEY");
  const url = trim("JEV_URL") ?? `${(trim("TYPESAFE_BASE_URL") ?? "https://api.typesafe.ai").replace(/\/+$/, "")}/v1/systemone`;
  const headers = new Headers({ "Content-Type": "application/json" });

  if (key && /^https:/i.test(url)) {
    headers.set("Authorization", `Bearer ${key}`);
  }

  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ model: trim("TYPESAFE_DEFAULT_MODEL") ?? "jev-latest", state, questions }), signal: AbortSignal.timeout(30_000) });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  }

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a developer script; a malformed answer fails at its reader
  return JSON.parse(withMeanScores(await res.text())) as { model: string; answers: Record<string, A> };
}
