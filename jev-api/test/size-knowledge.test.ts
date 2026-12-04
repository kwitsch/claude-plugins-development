import { describe, expect, it } from "vitest";
import { loadKnowledge } from "../src/hooks/size/knowledge.ts";

import type { Json } from "../src/shared/basics.ts";

type Knowledge = Parameters<typeof loadKnowledge>[1];

const fresh = (): Knowledge => ({ density: 3, persisted: Number.NaN, samples: 0, nctx: 32_768, loaded: undefined });

function fakeEngine(mode: "throw" | "reject", stored: Json) {
  const gets: Array<string> = [];
  let first = true;

  const $ = {
    store: {
      get(key: string): Promise<Json | undefined> {
        gets.push(key);

        if (first) {
          first = false;

          if (mode === "throw") {
            throw new Error("store exploded");
          }

          return Promise.reject(new Error("store exploded"));
        }

        return Promise.resolve(stored);
      },
    },
    clock: { after: () => ({ cancel: () => undefined }) },
  };

  // oxlint-disable-next-line quality/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- test double: only the engine members this test reaches are faked
  return { $: $ as unknown as Parameters<typeof loadKnowledge>[0], gets };
}

describe("loadKnowledge", () => {
  it("a store read that throws synchronously is read again by the next call", async () => {
    const { $, gets } = fakeEngine("throw", { v: 2, n: 10 });
    const k = fresh();

    await loadKnowledge($, k);

    expect(Number.isNaN(k.persisted)).toBe(true);

    await loadKnowledge($, k);

    expect(gets).toEqual(["density", "density"]);
    expect(k.persisted).toBe(2);
    expect(k.samples).toBe(10);
  });

  it("an async store rejection is read again by the next call", async () => {
    const { $, gets } = fakeEngine("reject", { v: 2, n: 10 });
    const k = fresh();

    await loadKnowledge($, k);

    await loadKnowledge($, k);

    expect(gets).toEqual(["density", "density"]);
    expect(k.persisted).toBe(2);
  });
});
