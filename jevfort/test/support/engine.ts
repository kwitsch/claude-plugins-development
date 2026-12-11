import type { AgentOfferInput, ModelUsage, SessionUsage, TurnUsage } from "claude-code";

/**
 * A `session.usage` answer with the context fill.
 *
 * @param percent - The fill percent.
 * @param tokens - The tokens in the context.
 * @returns The usage.
 */
export const usageAt = (percent: number, tokens = 1) => ({ startedAt: 0, context: { tokens, window: 100, percent }, rateLimits: [] }) satisfies SessionUsage;

/**
 * An `agent.offer` input.
 *
 * @param agent - The agent type.
 * @param description - Its description.
 * @param source - Where the agent comes from.
 * @returns The input.
 */
export const offered = (agent: string, description: string, source = "built-in") => ({ agent, description, source, provider: { plugin: "core", tier: "core" } }) satisfies AgentOfferInput;

/** A step's usage with the cache lifetime split the mod reads when the engine reports it. */
export type Usage = TurnUsage & { cache_creation?: { ephemeral_1h_input_tokens?: number; ephemeral_5m_input_tokens?: number } };

/** A usage of no tokens. */
export const ZERO_USAGE = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } satisfies ModelUsage;

/**
 * The answer of the plain model.
 *
 * @param text - The reply.
 * @returns The `model.complete` value.
 */
export const completion = (text: string) => ({ isAnswered: true, text, usage: ZERO_USAGE }) satisfies { isAnswered: true; text: string; usage: ModelUsage };

// WARNING: https://github.com/kwitsch/claude-code-plugin-tooling/issues/266 the kit rejects a plain CommandRunResult and the types reject { value }; this variable carries both
export const COMMAND_RAN = { text: "", value: undefined };
