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
  autoCompactPercent: number;
  taskCompactPercent: number;
  forceCompactPercent: number;
};

/**
 * Reads the options.
 *
 * @param options - The manifest's `userConfig` values.
 * @returns The configuration.
 */
export function readConfig(options: Options) {
  const threshold = (key: string, fallback: number) => {
    const v = options[key];

    return typeof v === "number" ? v : fallback;
  };

  const config: Config = {
    routing: options["routing"] !== false,
    stepEffort: options["stepEffort"] === true,
    subagents: options["subagents"] !== false,
    bypass: options["bypass"] !== false,
    agentTypes: options["agentTypes"] !== false,
    effortRange: bounds(options["minEffort"], options["maxEffort"]) ?? { minEffort: "low", maxEffort: "xhigh" },
    autoCompactPercent: threshold("autoCompactPercent", 20),
    taskCompactPercent: threshold("taskCompactPercent", 80),
    forceCompactPercent: threshold("forceCompactPercent", 95),
  };

  return config;
}
