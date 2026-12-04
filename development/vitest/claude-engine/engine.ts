import { frozen, isAssertion, isCallable, isData, message } from "./data.ts";
import { fits, OPS, parseOn, positionalInput, selects } from "./routing.ts";
import { elements, handle, matches, nodes } from "./ui.ts";
import type { HookApi, Plugin, TestApi } from "./types/api.ts";
import type { Caller, Ctx, EngineConfig, Hook } from "./types/engine.ts";
import type { Data, HookFn, Origin, Registration } from "./types/hook.ts";
import type { Mounted, Site, UiElement } from "./types/ui.ts";

const ENGINE: Origin = Object.freeze({ plugin: "engine", tier: "core" });
const TIERS = ["prepend", "user", "append", "builtin"];
const STREAMING = new Set(["turn.step", "process.spawn"]);

let loads = 0;

export class Engine {
  cfg: EngineConfig;
  hooks: Array<Hook> = [];
  stubs: Array<Hook> = [];
  started = false;
  loading: Promise<void> | undefined = undefined;
  reported: Array<string> = [];
  fatal: Array<unknown> = [];
  mounts = new Set<Site>();
  activity = 0;
  seq = 0;

  constructor(cfg: EngineConfig) {
    this.cfg = cfg;
  }

  // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
  stubOn = (event: string, a: HookFn | Data, b?: HookFn): Registration => {
    if (this.started) {
      throw new Error(`on("${event}") after the test first called $`);
    }

    const { fn, matcher } = parseOn(event, a, b);
    const hook: Hook = { plugin: "test", tier: "core", idx: Infinity, event, matcher, fn };

    this.stubs.push(hook);

    return { catch: (handler) => void (hook.catcher = handler) };
  };

  load() {
    this.started = true;

    this.loading ??= (async () => {
      const href = this.cfg.module.href;

      const mod: unknown = await import(`${href}${this.cfg.module.search ? "&" : "?"}claude-engine-vitest=${loads++}`);

      const register = isData(mod) ? mod.register : undefined;

      if (!isCallable(register)) {
        throw new Error(`${href}: exports no register function`);
      }

      const list: Array<{ name: string; tier: string; register: Plugin["register"]; options: unknown }> = [
        { name: this.cfg.plugin, tier: this.cfg.tier ?? "user", register, options: this.cfg.options },
        ...(this.cfg.plugins ?? []).map((p) => ({ ...p, tier: p.tier ?? "user", options: {} })),
      ];

      list.sort((x, y) => TIERS.indexOf(x.tier) - TIERS.indexOf(y.tier));

      list.forEach((p, idx) => {
        const bare = new Set<string>();

        p.register((event: string, a: HookFn | Data, b?: HookFn) => {
          const { fn, matcher } = parseOn(event, a, b);

          if (matcher === undefined) {
            if (bare.has(event)) {
              throw new Error(`${p.name}: ${event} registered twice without a matcher`);
            }

            bare.add(event);
          }

          const hook: Hook = { plugin: p.name, tier: p.tier, idx, event, matcher, fn };

          this.hooks.push(hook);

          return { catch: (handler) => void (hook.catcher = handler) };
        }, p.options ?? {});
      });
    })();

    return this.loading;
  }

  report(hook: Hook, err: unknown) {
    const where = hook.plugin === "test" ? `the test's ${hook.event} hook` : `${hook.plugin}'s ${hook.event} hook`;

    this.reported.push(`in ${where}: ${message(err)}`);

    if (isAssertion(err)) {
      this.fatal.push(err);
    }
  }

  chain(event: string, e: Data, caller?: Caller) {
    const plugins = this.hooks.filter((h) => {
      if (!selects(h.event, event) || !fits(h.matcher, e)) {
        return false;
      }

      if (!caller) {
        return true;
      }

      if (h.idx > caller.idx) {
        return false;
      }

      return h.plugin !== caller.plugin || (caller.hook !== undefined && caller.hook !== h && caller.active());
    });

    return [...plugins, ...this.stubs.filter((h) => selects(h.event, event) && fits(h.matcher, e))];
  }

  bottom(event: string, e: Data) {
    if (event === "ui.invalidate") {
      for (const m of this.mounts) {
        if (e.event === "ui.render") {
          m.redraw();
        }
      }

      return { value: undefined };
    }

    if (event === "session.append") {
      return { message: e.message, uuid: e.uuid };
    }

    throw new Error(`no implementation for ${event}`);
  }

  dispatch(event: string, input: Data, ctx: Ctx) {
    const hooks = this.chain(event, input, ctx.caller);
    const signal = ctx.signal ?? new AbortController().signal;
    const bottom = ctx.bottom ?? ((e: Data) => this.bottom(event, e));
    const nextFor = (i: number, called: { value: boolean }, sig = signal, below = signal) => Object.assign((e2: Data) => (called.value = true, step(i + 1, e2, below)), { origin: ctx.origin, event, signal: sig });

    const stream = async function*(this: Engine, i: number, e: Data, _sig?: AbortSignal): AsyncGenerator<unknown, unknown> {
      this.activity++;

      if (i === hooks.length) {
        return await bottom(e);
      }

      const h = hooks[i];
      const called = { value: false };
      const { $, end } = this.api(h);

      try {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- hook functions are user code typed loosely; the engine drives them as generators
        return yield* h.fn($, frozen(e), nextFor(i, called)) as AsyncGenerator<unknown, unknown>;
      } catch (error) {
        if (h.catcher) {
          try {
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- hook functions are user code typed loosely; the engine drives them as generators
            return yield* h.catcher($, frozen(e), Object.assign(nextFor(i, called), { error: { kind: "throw", message: message(error) }, called: called.value })) as AsyncGenerator<unknown, unknown>;
          } catch {
          }
        }

        this.report(h, error);

        if (called.value) {
          throw error;
        }

        return yield* stream.call(this, i + 1, e);
      } finally {
        end();
      }
    };

    const step = STREAMING.has(event)
      ? stream.bind(this)
      // oxlint-disable-next-line landmines/no-explicit-return-types, quality/no-unknown-returns -- inferring this type breaks callers; the result is whatever the mod under test returned
      : async (i: number, e: Data, sig = signal): Promise<unknown> => {
        this.activity++;

        if (i === hooks.length) {
          return bottom(e);
        }

        const h = hooks[i];
        const called = { value: false };
        let pending: unknown;
        let settled = false;
        const own = new AbortController();
        const next = nextFor(i, called, sig, AbortSignal.any([sig, own.signal]));

        const tracked = Object.assign((e2: Data) => {
          pending = next(e2);

          void Promise.resolve(pending).then(() => (settled = true), () => (settled = true));

          return pending;
        }, next);

        const { $, end } = this.api(h);

        try {
          const r = await h.fn($, frozen(e), tracked);

          if (pending && !settled) {
            own.abort();
          }

          return r;
        } catch (error) {
          if (h.catcher) {
            try {
              const r = await h.catcher($, frozen(e), Object.assign(tracked, { error: { kind: "throw", message: message(error) }, called: called.value }));

              if (pending && !settled) {
                own.abort();
              }

              return r;
            } catch {
            }
          }

          this.report(h, error);

          if (pending) {
            return pending;
          }

          return await step(i + 1, e, sig);
        } finally {
          end();

          this.activity++;
        }
      };

    return step(0, input);
  }

  engine() {
    const fire = (event: string, input: Data) => {
      if (OPS.has(event)) {
        throw new Error(`$.${event} is a mods API call: a test cannot fire it, trigger it through a mod`);
      }

      if (STREAMING.has(event)) {
        return async function*(this: Engine) {
          await this.load();

          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- hook functions are user code typed loosely; the engine drives them as generators
          return yield* this.dispatch(event, input, { origin: ENGINE }) as AsyncGenerator<unknown, unknown>;
        }.call(this);
      }

      return this.load().then(() => this.dispatch(event, input, { origin: ENGINE }));
    };

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the Proxy test double answers every member
    return new Proxy({}, {
      get: (_, ns) =>
        new Proxy({}, {
          get: (_2, v) => {
            if (ns === "ui" && v === "mount") {
              return (e: Data) => this.load().then(() => this.mount(e));
            }

            if (ns === "ui" && v === "press") {
              return (t: { plugin: string; requestId?: string; key: string }) => this.load().then(() => this.control("ui.press", t, "Button", (b) => handle(b, "onPress")));
            }

            return (input: Data = {}) => fire(`${String(ns)}.${String(v)}`, input);
          },
        }),
    }) as TestApi;
  }

  api(hook: Hook) {
    let running = true;
    const caller: Caller = { plugin: hook.plugin, idx: hook.idx, hook, active: () => running };
    const origin = Object.freeze({ plugin: hook.plugin, tier: hook.tier });

    const call = async (event: string, input: Data, signal?: AbortSignal) => {
      await this.load();

      const r: unknown = await this.dispatch(event, input, { origin, caller, signal });

      if (r && typeof r === "object" && "deny" in r && r.deny !== undefined) {
        throw new Error(message(r.deny));
      }

      if (r && typeof r === "object" && "value" in r) {
        return r.value;
      }

      const err = new Error(`${event}: returned neither { value } nor { deny }`);

      this.fatal.push(err);

      throw err;
    };

    const timer = (event: string, ms: number, fn: () => void | Promise<void>, repeat: boolean) => {
      const ctl = new AbortController();

      (async () => {
        do {
          await call(event, { ms }, ctl.signal);

          if (ctl.signal.aborted) {
            return;
          }

          void fn();
        } while (repeat);
      })().catch((error: unknown) => ctl.signal.aborted || this.report(hook, error));

      return { cancel: () => ctl.abort() };
    };

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the Proxy test double answers every member
    const $ = new Proxy({}, {
      get: (_, ns) =>
        new Proxy({}, {
          get: (_2, v) => {
            const event = `${String(ns)}.${String(v)}`;

            if (event === "ui.resolve") {
              return () => elements;
            }

            if (event === "clock.every") {
              return (ms: number, fn: () => void | Promise<void>) => timer(event, ms, fn, true);
            }

            if (event === "clock.after") {
              return (ms: number, fn: () => void | Promise<void>) => timer(event, ms, fn, false);
            }

            if (event === "ui.invalidate" || event === "ui.log") {
              return (...args: Array<unknown>) => void call(event, positionalInput(event, args)).catch((error: unknown) => this.report(hook, error));
            }

            return (...args: Array<unknown>) => {
              const p = call(event, positionalInput(event, args));

              p.catch((error: unknown) => this.reported.push(`in ${hook.plugin}'s ${hook.event} hook: $.${event} rejected: ${message(error)}`));

              return p;
            };
          },
        }),
    }) as HookApi;

    return { $, end: () => (running = false) };
  }

  // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
  async mount(e: Data): Promise<Mounted> {
    const site: Site = { e, tree: undefined, drawing: Promise.resolve(), mounted: true, redraw: () => undefined };

    const render = async () => {
      if (!site.mounted) {
        return;
      }

      this.activity++;

      site.tree = await this.dispatch("ui.render", e, { origin: ENGINE });

      this.activity++;
    };

    site.redraw = () => {
      site.drawing = site.drawing.then(render).catch((error: unknown) => this.reported.push(`ui.render: ${message(error)}`));
    };

    this.mounts.add(site);

    await render();

    const drawn = async () => {
      await site.drawing;

      return nodes(site.tree);
    };

    // oxlint-disable-next-line quality/no-unknown-returns -- engine dispatch hands back the arbitrary hook payload
    const controlOn = (event: string, type: string, key: string, act: (n: UiElement) => unknown) => this.control(event, { plugin: e.plugin, requestId: e.requestId, key }, type, act, site);

    return {
      find: async (q) => (await drawn()).find((n) => matches(n, q)),
      findAll: async (q = {}) => (await drawn()).filter((n) => matches(n, q)),
      press: ({ key }) => controlOn("ui.press", "Button", key, (b) => handle(b, "onPress")),
      input: ({ key, text, kind }) => controlOn("ui.input", "Input", key, (n) => (kind === "change" ? handle(n, "onInput", text) : handle(n, "onSubmit", text))),
      select: ({ key, value }) => controlOn("ui.select", "Select", key, (n) => handle(n, "onSelect", value)),
      unmount: async () => {
        await site.drawing;

        site.mounted = false;

        this.mounts.delete(site);
      },
    };
  }

  // oxlint-disable-next-line quality/no-unknown-returns -- engine dispatch hands back the arbitrary hook payload
  async control(event: string, target: { plugin: unknown; requestId?: unknown; key: string }, type: string, act: (n: UiElement) => unknown, site?: Site) {
    const sites = site ? [site] : [...this.mounts].filter((s) => s.e.plugin === target.plugin && (target.requestId === undefined || s.e.requestId === target.requestId));

    await Promise.all(sites.map((s) => s.drawing));

    const found = sites.flatMap((s) => nodes(s.tree)).filter((n) => n.type === type && n.props?.key === target.key);

    if (found.length !== 1) {
      throw new Error(`${event}: ${found.length ? "several" : "no"} ${type} with key "${target.key}" is drawn`);
    }

    const e = { plugin: target.plugin, requestId: target.requestId ?? sites[0]?.e.requestId, key: target.key };

    const r = await this.dispatch(event, e, { origin: ENGINE, bottom: () => act(found[0]) });

    await Promise.all(sites.map((s) => s.drawing));

    return r;
  }

  async settle() {
    for (let n = 0;; n++) {
      if (n > 10_000) {
        throw new Error("settle: work never stops (a zero-period timer?)");
      }

      const before = this.activity;

      await new Promise((r) => {
        setImmediate(r);
      });

      await Promise.all([...this.mounts].map((s) => s.drawing));

      if (this.activity === before) {
        return;
      }
    }
  }
}
