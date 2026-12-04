import type { register } from "../../src/hooks/register.ts";

// oxlint-disable-next-line quality/no-unknown-returns -- open boundary: a recorded hook resolves whatever its event answers
type Hook = (...args: Array<unknown>) => Promise<unknown>;

/**
 * An `on` that records the hooks a module registers.
 *
 * @returns The recorded hooks and the `on` to pass to `register`.
 */
export const hookRegistry = () => {
  const hooks = new Map<string, Hook>();
  const record = (event: string, hook: Hook) => void hooks.set(event, hook);

  // oxlint-disable-next-line quality/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- test double: records hooks only, the rest of the engine's `on` is not reached
  const on = record as unknown as Parameters<typeof register>[0];

  return { hooks, on };
};

interface Outcome {
  result?: string;
  deny?: string;
}

/**
 * Reads the answer or the denial of a tool call.
 *
 * @param v - What the `tool.call` hook resolved with.
 * @returns Its `result` and `deny` when they are strings.
 */
export const toResult = (v: unknown) => {
  const out: Outcome = {};

  if (typeof v === "object" && v !== null) {
    if ("result" in v && typeof v.result === "string") {
      out.result = v.result;
    }

    if ("deny" in v && typeof v.deny === "string") {
      out.deny = v.deny;
    }
  }

  return out;
};

export function deferred<T>() {
  const ends = { resolve: (_value: T) => {}, reject: (_reason: Error) => {} };

  const promise = new Promise<T>((resolve, reject) => {
    ends.resolve = resolve;
    ends.reject = reject;
  });

  return { promise, resolve: ends.resolve, reject: ends.reject };
}
