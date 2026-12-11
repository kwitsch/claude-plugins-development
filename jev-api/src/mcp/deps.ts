import type { ZodType } from "zod";
import type { Json } from "../shared/basics.js";

/** The HTTP transport injected into the TypeSafe AI SDK provider. */
export type SignalFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }, signal: AbortSignal) => Promise<{ status: number; text: string }>;

/** The structured object Haiku returns: one answer record per question id. */
export type HaikuOutput = { answers: Record<string, Record<string, Json>> };

/** Runs a structured Claude Code generation through the AI SDK. */
export type RunHaiku = (prompt: string, schema: ZodType, timeoutMs: number, signal: AbortSignal) => Promise<HaikuOutput>;

/** The I/O the server's logic uses, injected so tests can stand in for every piece. */
export type Deps = {
  /** The TypeSafe provider's transport; tests pass a double that sees the request and signal. */
  fetch: SignalFetch;
  /** serve.ts passes the Claude Code AI SDK generator. */
  runHaiku: RunHaiku;
  /** Date.now in serve.ts; tests inject. */
  now: () => number;
  /** join(CLAUDE_PLUGIN_DATA, "density.json"); undefined when the variable is unset or blank. */
  densityFile: string | undefined;
};
