import { test as vitestTest } from "vitest";
import { Engine } from "./engine.ts";
import { buildMock } from "./mock.ts";
import type { Body, EngineConfig, TestOptions } from "./types/engine.ts";
import type { On } from "./types/hook.ts";

export type { On };

/**
 * Creates the kit for one hooks module.
 *
 * @param cfg - The hooks module and plugin every test loads; a test's own `options` are merged over `cfg.options`.
 * @returns The kit's `test` and `mock`.
 */
export function createKit(cfg: EngineConfig) {
  const engines = new WeakMap<On, Engine>();
  // oxlint-disable-next-line vitest/valid-title, vitest/expect-expect -- the title and the body are the caller's test
  const run = cfg.runner ?? ((n: string, o: { timeout: number }, f: () => Promise<void>) => vitestTest(n, o, f));

  function test(name: string, body: Body): void;
  function test(name: string, opts: TestOptions, body: Body): void;
  function test(name: string, a: TestOptions | Body, b?: Body) {
    const opts = typeof a === "function" ? {} : a;
    const body = typeof a === "function" ? a : b;

    run(name, { timeout: opts.timeoutMs ?? 5000 }, async () => {
      const engine = new Engine({ ...cfg, options: { ...cfg.options, ...opts.options }, plugins: opts.plugins });

      engines.set(engine.stubOn, engine);

      try {
        if (!body) {
          throw new TypeError("body is not a function");
        }

        await body(engine.engine(), engine.stubOn);

        if (engine.fatal.length) {
          throw engine.fatal[0];
        }
      } catch (error) {
        if (engine.reported.length && error instanceof Error) {
          error.message = `${error.message}\n\nthe engine reported:\n${engine.reported.map((l) => `  ${l}`).join("\n")}`;
        }

        throw error;
      }
    });
  }

  const engineOf = (on: On) => {
    const e = engines.get(on);

    if (!e) {
      throw new Error("mock: pass the test's own on");
    }

    return e;
  };

  const mock = buildMock(engineOf);

  return { test, mock };
}
