import type { Register } from "claude-code";
import type { Effort } from "../effort/effort.js";
import { bounds } from "../effort/estimate.js";

type Options = Parameters<Register>[1];

/** The manifest's `userConfig` values the mod reads, with the defaults of an absent value. */
export type Config = {
  routing: boolean;
  stepEffort: boolean;
  subagents: boolean;
  bypass: boolean;
  agentTypes: boolean;
  effortRange: { minEffort: Effort; maxEffort: Effort };
};

/**
 * Reads the options.
 *
 * @param options - The manifest's `userConfig` values.
 * @returns The configuration.
 */
export function readConfig(options: Options) {
  const config: Config = {
    routing: options["routing"] !== false,
    stepEffort: options["stepEffort"] === true,
    subagents: options["subagents"] !== false,
    bypass: options["bypass"] !== false,
    agentTypes: options["agentTypes"] !== false,
    effortRange: bounds(options["minEffort"], options["maxEffort"]) ?? { minEffort: "low", maxEffort: "xhigh" },
  };

  return config;
}
