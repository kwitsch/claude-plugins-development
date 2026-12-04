import type { Data } from "./types/hook.ts";

export const isData = (v: unknown): v is Data => typeof v === "object" && v !== null;

// oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
export const isCallable = (v: unknown): v is (...args: Array<unknown>) => unknown => typeof v === "function";

const freeze = (o: unknown): void => {
  if (isData(o) && !Object.isFrozen(o)) {
    Object.freeze(o);

    for (const k of Object.keys(o)) {
      freeze(o[k]);
    }
  }
};

export const frozen = <T>(v: T) => {
  let c = v;

  try {
    c = structuredClone(v);
  } catch {
  }

  freeze(c);

  return c;
};

export const isAssertion = (err: unknown) => isData(err) && (err.name === "AssertionError" || err.matcherResult !== undefined);

export const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
