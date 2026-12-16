import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("uses string-literal plugin and key in every $.state reference", () => {
  const source = readFileSync(new URL("register.ts", import.meta.url), "utf8");
  const calls = [...source.matchAll(/\$\.state\.(?:set|get)\(\s*\{([^}]*)\}/g)];

  expect(calls.length).toBeGreaterThan(0);

  for (const [, reference] of calls) {
    expect(reference).toMatch(/plugin:\s*"[^"]+"/);
    expect(reference).toMatch(/key:\s*"[^"]+"/);
  }
});
