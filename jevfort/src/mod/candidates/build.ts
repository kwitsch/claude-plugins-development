import type { SessionMessage, ToolUseSummary as ToolUse } from "claude-code";
import { text } from "../context/context.js";
import type { Io } from "../engine/io.js";
import { MAX_CHOICE_OPTIONS, JEV_TOOL_PREFIX } from "../jev/tools.js";
import { turn } from "../state/turn.js";
import { bash, clipScript, MAX_READS, MAX_STATS } from "./candidates.js";
import type { Candidate } from "./candidates.js";
import { mentionedPaths, quotedTerms } from "./mentions.js";
import { offerableSkills } from "./offerable.js";
import { projectCommands } from "./project.js";
import { absolute, isSafeToOffer } from "./safety.js";
import { AUTH_TOOL, relevant } from "./skills.js";
import { newCache, newScan } from "./turn-cache.js";
import type { TurnCache } from "./turn-cache.js";

async function mentionedReads(io: Io, cache: TurnCache, cwd: string, texts: Array<string>, calls: ReadonlyArray<ToolUse>) {
  const { statted, scan } = cache;
  const out: Array<Candidate> = [];
  const alreadyRead = new Set(calls.flatMap((c) => (c.tool === "Read" ? [absolute(cwd, text(c.input.file_path))] : [])));
  const offered = new Set<string>();
  let reads = 0;
  let probes = 0;

  for (const p of mentionedPaths(texts, scan.paths)) {
    if (reads >= MAX_READS) {
      break;
    }

    if (p.startsWith("~")) {
      continue;
    }

    const file = absolute(cwd, p);

    if (offered.has(file) || alreadyRead.has(file) || !isSafeToOffer(file, cwd)) {
      continue;
    }

    if (!statted.has(file)) {
      if (probes >= MAX_STATS) {
        continue;
      }

      probes += 1;

      statted.set(file, await io.stat(file).catch(() => undefined));
    }

    const stat = statted.get(file);

    if (stat?.kind !== "file" || stat.isLink || stat.size > 2_000_000) {
      continue;
    }

    out.push({ key: `read ${p}`, description: `Read the file ${p}`, tool: "Read", input: { file_path: file } });

    offered.add(file);

    reads += 1;
  }

  return out;
}

async function stepZeroOffers(io: Io, request: string, calls: ReadonlyArray<ToolUse>) {
  const out: Array<Candidate> = [];

  for (const c of relevant(request, await offerableSkills(io))) {
    out.push({ key: `skill ${c.name}`, description: `Use the skill or command "${c.name}": ${clipScript(c.description)}`, tool: "Skill", input: { skill: c.name } });
  }

  const loaded = new Set(calls.flatMap((c) => (c.tool === "ToolSearch" ? [text(c.input.query)] : [])));

  const tools = (await (turn.toolListing ?? io.tools()).catch(() => [])).filter((t) => t.mcp && !AUTH_TOOL.test(t.name) && !t.name.startsWith(JEV_TOOL_PREFIX) && !loaded.has(`select:${t.name}`));

  for (const t of relevant(request, tools)) {
    out.push({ key: `load ${t.name}`, description: `Load the tool ${t.name}: ${clipScript(t.description)}`, tool: "ToolSearch", input: { query: `select:${t.name}`, max_results: 1 } });
  }

  return out;
}

/**
 * The actions Jev may take at a step: mentioned files to read, searches for quoted terms, project commands and, at step 0, skills and deferred tools.
 *
 * @param io - The engine.
 * @param request - The user's request.
 * @param steps - The turn's messages after the request.
 * @param calls - The tool calls of the steps.
 * @param stepIndex - The step's index.
 * @param cache - The turn's cache.
 * @returns The candidates, at most `MAX_CHOICE_OPTIONS - 1`.
 */
export async function buildCandidates(io: Io, request: string, steps: ReadonlyArray<SessionMessage>, calls: ReadonlyArray<ToolUse>, stepIndex: number, cache: TurnCache = newCache()) {
  const cwd = await io.cwd();

  if (cache.cwd !== cwd) {
    cache.cwd = cwd;
    cache.project = undefined;
  }

  if (cache.scan.request !== undefined && (cache.scan.request !== request || steps.length < cache.scan.steps)) {
    cache.scan = newScan();
  }

  const { scan } = cache;
  const texts = scan.request === undefined ? [request] : [];

  scan.request = request;

  for (; scan.steps < steps.length; scan.steps++) {
    texts.push(steps[scan.steps].text);
  }

  calls.forEach((c, i) => {
    if (c.text === undefined || scan.calls.has(i)) {
      return;
    }

    scan.calls.add(i);

    texts.push(c.text);
  });

  const out = await mentionedReads(io, cache, cwd, texts, calls);

  for (const term of quotedTerms(request)) {
    out.push(bash(`grep -rnF --exclude-dir=node_modules --exclude-dir=.git -- '${term}' .`, `Search the project for the text "${term}"`));
  }

  out.push(...(cache.project ??= await projectCommands(io, cwd)));

  if (stepIndex === 0) {
    out.push(...await stepZeroOffers(io, request, calls));
  }

  return out.slice(0, MAX_CHOICE_OPTIONS - 1);
}
