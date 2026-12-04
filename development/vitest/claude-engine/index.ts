import { isRegExp } from "node:util/types";
import { test as vitestTest } from "vitest";

/** Who fires an event: a plugin (or `engine`/`test`) and its tier. */
interface Origin {
  /** The plugin's name. */
  plugin: string;
  /** Its tier. */
  tier: string;
}

/** An event's input, and the fields a matcher compares. */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- engine event input: the test double carries whatever the mod under test fires
type Data = Record<string, unknown>;

/** What `$.clock.every` and `$.clock.after` return. */
type Timer = {
  /** Stops the timer: drops its held wait. */
  cancel: () => void;
};

/** The `next` a hook gets: calls the rest of the chain and carries the dispatch's context. */
interface Next {
  /** Runs the rest of the chain with `e`; returns its result (a Promise, or an async generator for a streaming event). */
  // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
  (e: Data): unknown;
  /** Who fired the event. */
  origin: Origin;
  /** The event name. */
  event: string;
  /** Aborted when the event's caller gives up (a cancelled timer). */
  signal: AbortSignal;
  /** Why the hook failed; set only for a `.catch` handler. */
  error?: { kind: string; message: string };
  /** Whether the failed hook had called `next`; set only for a `.catch` handler. */
  called?: boolean;
}

/** A hook function as a mod registers it (or a test stub): its `$`, the event's input and `next`. */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type, quality/no-unknown-returns -- engine double: event input and result are whatever the mod under test fires and returns
type HookFn = ($: HookApi, e: Data, next: Next) => unknown;

/** What `on(...)` returns. */
interface Registration {
  /** Sets the handler that answers in place of the hook when it throws. */
  catch: (handler: HookFn) => void;
}

/** The `on` a mod's `register` (and a test) gets: `on(event, fn)` or `on(event, matcher, fn)`. */
export interface On {
  /** Hooks `event` (a name, `ns.*` or `*`). */
  (event: string, fn: HookFn): Registration;
  /** Hooks `event` for inputs holding every field of `matcher`. */
  (event: string, matcher: Data, fn: HookFn): Registration;
}

/** A mods API call or a fired event: resolves to its result. */
// oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
type Call = (...args: Array<unknown>) => Promise<unknown>;

/** The `$` a hook gets; each namespace with own members also takes every other name as a `Call`. */
type HookApi = {
  /** Drawing. */
  ui: {
    /** The element factories of a render site. */
    // oxlint-disable-next-line quality/no-unsafe-dictionary-type -- engine event input: the test double carries whatever the mod under test fires
    resolve: (e?: unknown) => Record<string, (props?: Data) => UiElement>;
    /** Queues a redraw of the sites of an event. */
    invalidate: (...args: Array<unknown>) => void;
  } & Record<string, Call>;
  /** Timers. */
  clock: {
    /** Runs `fn` every `ms`. */
    every: (ms: number, fn: () => void | Promise<void>) => Timer;
    /** Runs `fn` once after `ms`. */
    after: (ms: number, fn: () => void | Promise<void>) => Timer;
  } & Record<string, Call>;
} & Record<string, Record<string, Call>>;

// oxlint-disable-next-line quality/no-unsafe-dictionary-type, quality/no-unknown-returns -- engine double: event input and result are whatever the mod under test fires and returns
type Fire = (input?: Data) => Promise<unknown>;

type TestApi = {
  ui: {
    // oxlint-disable-next-line quality/no-unsafe-dictionary-type -- engine event input: the test double carries whatever the mod under test fires
    mount: (e: Data) => Promise<Mounted>;
    // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
    press: (target: { plugin: string; requestId?: string; key: string }) => Promise<unknown>;
  } & Record<string, Fire>;
  turn: {
    // oxlint-disable-next-line quality/no-unsafe-dictionary-type -- engine event input: the test double carries whatever the mod under test fires
    step: (input?: Data) => AsyncGenerator<unknown, unknown>;
  } & Record<string, Fire>;
  process: {
    // oxlint-disable-next-line quality/no-unsafe-dictionary-type -- engine event input: the test double carries whatever the mod under test fires
    spawn: (input?: Data) => AsyncGenerator<unknown, unknown>;
  } & Record<string, Fire>;
} & Record<string, Record<string, Fire>>;

interface Query {
  type?: string;
  text?: string | RegExp;
  key?: string;
}

interface Mounted {
  find(q: Query): Promise<UiElement | undefined>;
  findAll(q?: Query): Promise<Array<UiElement>>;
  // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
  press(t: { key: string }): Promise<unknown>;
  // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
  input(t: { key: string; text: string; kind?: string }): Promise<unknown>;
  // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
  select(t: { key: string; value: unknown }): Promise<unknown>;
  unmount(): Promise<void>;
}

interface TestOptions {
  options?: Data;
  plugins?: Array<Plugin>;
  timeoutMs?: number;
}

type Body = ($: TestApi, on: On) => void | Promise<void>;

interface Caller {
  plugin: string;
  idx: number;
  hook: Hook;
  active: () => boolean;
}

interface Ctx {
  origin: Origin;
  caller?: Caller;
  signal?: AbortSignal;
  // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
  bottom?: (e: Data) => unknown;
}

/** An inline plugin of a test (`plugins` option). */
interface Plugin {
  /** The plugin's name. */
  name: string;
  /** Its tier (`user` when not given). */
  tier?: string;
  /** Registers its hooks. */
  register: (on: On, options: unknown) => void;
}

/** A drawn element: plain `{ type, props, children }` data. */
interface UiElement {
  /** The element name. */
  type: string;
  /** Its props. */
  props: Data;
  /** Its children. */
  children: Array<unknown>;
}

interface Hook {
  plugin: string;
  tier: string;
  idx: number;
  event: string;
  matcher?: Data;
  fn: HookFn;
  catcher?: HookFn;
}

interface Site {
  e: Data;
  tree: unknown;
  drawing: Promise<unknown>;
  mounted: boolean;
  redraw: () => void;
}

/** What `createKit` and a test hand an engine. */
interface EngineConfig {
  /** The built hooks module. */
  module: URL;
  /** The plugin's name. */
  plugin: string;
  /** The tier it loads in (`user` when not given). */
  tier?: string;
  /** The `options` its `register(on, options)` gets. */
  options?: Data;
  /** Inline plugins loaded with it. */
  plugins?: Array<Plugin>;
  /** What stands for vitest's `test` (the kit's own tests). */
  runner?: (name: string, opts: { timeout: number }, fn: () => Promise<void>) => void;
}

const ENGINE: Origin = Object.freeze({ plugin: "engine", tier: "core" });
const TIERS = ["prepend", "user", "append", "builtin"];
const STREAMING = new Set(["turn.step", "process.spawn"]);

interface PositionalTable {
  [method: string]: Array<string> | undefined;
}

const POSITIONAL: PositionalTable = {
  "mcp.connect": ["server"],
  "mcp.call": ["server", "tool", "args"],
  "model.classify": ["text", "labels", "options"],
  "audio.speak": ["text", "..."],
  "ui.toast": ["text", "..."],
  "ui.status": ["text"],
  "ui.log": ["text", "..."],
  "ui.notice": ["tool_use_id", "text"],
  "ui.invalidate": ["event"],
  "fs.read": ["path"],
  "fs.write": ["path", "text"],
  "fs.list": ["path"],
  "fs.exists": ["path"],
  "fs.stat": ["path"],
  "store.get": ["key"],
  "store.set": ["key", "value"],
  "store.delete": ["key"],
  "clock.sleep": ["ms"],
  "http.fetch": ["url", "init"],
  "process.run": ["argv", "init"],
  "env.get": ["name"],
  "env.set": ["name", "value"],
};

const OPS = new Set([...Object.keys(POSITIONAL), "ui.open", "ui.close", "ui.resolve", "ui.blit", "clock.now", "clock.after", "clock.every", "store.keys", "session.messages", "tool.register", "command.register", "model.complete", "model.fork"]);

const isData = (v: unknown): v is Data => typeof v === "object" && v !== null;

// oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
const isCallable = (v: unknown): v is (...args: Array<unknown>) => unknown => typeof v === "function";

const freeze = (o: unknown): void => {
  if (isData(o) && !Object.isFrozen(o)) {
    Object.freeze(o);

    for (const k of Object.keys(o)) {
      freeze(o[k]);
    }
  }
};

const frozen = <T>(v: T) => {
  let c = v;

  try {
    c = structuredClone(v);
  } catch {
  }

  freeze(c);

  return c;
};

const fits = (matcher: Data | undefined, e: unknown): boolean =>
  matcher === undefined || Object.entries(matcher).every(([k, m]) => {
    const v = isData(e) ? e[k] : undefined;

    if (Array.isArray(m)) {
      return m.includes(v);
    }

    return isData(m) ? isData(v) && fits(m, v) : v === m;
  });

const selects = (pattern: string, event: string) => pattern === event || pattern === "*" || (pattern.endsWith(".*") && event.startsWith(pattern.slice(0, -1)));

const parseOn = (event: string, a: HookFn | Data, b?: HookFn) => {
  const fn = b ?? a;

  if (typeof fn !== "function") {
    throw new TypeError(`on("${event}"): no hook function`);
  }

  return { fn, matcher: b === undefined || typeof a === "function" ? undefined : a };
};

const isAssertion = (err: unknown) => isData(err) && (err.name === "AssertionError" || err.matcherResult !== undefined);

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

const textOf = (n: unknown): string => {
  const children: Array<unknown> = isData(n) && Array.isArray(n.children) ? n.children : [];

  return children.map((c) => (typeof c === "string" || typeof c === "number" ? String(c) : isData(c) ? textOf(c) : "")).join("");
};

const isElement = (n: unknown): n is UiElement => isData(n) && typeof n.type === "string";

const nodes = (n: unknown, out: Array<UiElement> = []): Array<UiElement> => {
  if (Array.isArray(n)) {
    for (const c of n) {
      nodes(c, out);
    }
  } else if (isElement(n)) {
    out.push(n);

    nodes(n.children ?? [], out);
  }

  return out;
};

const matches = (n: UiElement, q: Query) =>
  (q.type === undefined || n.type === q.type) && (q.key === undefined || n.props?.key === q.key)
  && (q.text === undefined || (isRegExp(q.text) ? q.text.test(textOf(n)) : textOf(n).includes(q.text)));

const handle = (n: UiElement, name: string, ...args: Array<unknown>) => {
  const f = n.props[name];

  return isCallable(f) ? f(...args) : undefined;
};

interface ElementFactories {
  [type: string]: (props?: Data) => UiElement;
}

const elements = new Proxy({}, {
  get: (_, type) =>
    typeof type === "string"
      ? (props: Data = {}) => {
        const { children, ...rest } = props;

        return { type, props: rest, children: children === undefined ? [] : [children].flat() };
      }
      : undefined,
}) as ElementFactories;

let loads = 0;

class Engine {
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

    const input = (event: string, args: Array<unknown>) => {
      const names = POSITIONAL[event];

      if (!names) {
        const first = args[0] ?? {};

        return isData(first) ? first : {};
      }

      const out: Data = {};

      names.forEach((n, i) => (n === "..." ? Object.assign(out, args[i]) : args[i] !== undefined && (out[n] = args[i])));

      return out;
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
              return (...args: Array<unknown>) => void call(event, input(event, args)).catch((error: unknown) => this.report(hook, error));
            }

            return (...args: Array<unknown>) => {
              const p = call(event, input(event, args));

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

  const mock = {
    clock(on: On, options: { now?: number } = {}) {
      const engine = engineOf(on);
      let now = options.now ?? 0;
      const waits: Array<{ due: number; seq: number; resolve: (v?: unknown) => void }> = [];

      const wait = (ms: number, signal?: AbortSignal) =>
        new Promise((resolve) => {
          const w = { due: now + ms, seq: engine.seq++, resolve };

          waits.push(w);

          signal?.addEventListener("abort", () => {
            const i = waits.indexOf(w);

            if (i >= 0) {
              waits.splice(i, 1);
            }
          }, { once: true });
        });

      on("clock.now", () => ({ value: now }));

      for (const ev of ["clock.sleep", "clock.after", "clock.every"]) {
        on(ev, async (_$, e, next) => (await wait(Number(e.ms), next.signal), { value: undefined }));
      }

      const advance = async (ms: number) => {
        const end = now + ms;

        await engine.settle();

        for (;;) {
          const due = waits.filter((w) => w.due <= end).sort((a, b) => a.due - b.due || a.seq - b.seq)[0];

          if (!due) {
            break;
          }

          waits.splice(waits.indexOf(due), 1);

          now = due.due;

          due.resolve();

          engine.activity++;

          await engine.settle();
        }

        now = end;

        await engine.settle();
      };

      return {
        now: () => now,
        advance,
        set: (ms: number) => advance(ms - now),
        settle: () => advance(0),
        sleep: (ms: number) => wait(ms),
      };
    },
    store(on: On, entries: Data = {}) {
      const m = new Map<string, unknown>(Object.entries(entries));

      on("store.get", (_$, e) => ({ value: m.get(String(e.key)) }));

      on("store.set", (_$, e) => (m.set(String(e.key), e.value), { value: undefined }));

      on("store.delete", (_$, e) => (m.delete(String(e.key)), { value: undefined }));

      on("store.keys", () => ({ value: [...m.keys()] }));
    },
    env(on: On, variables: Record<string, string | undefined>) {
      on("env.get", (_$, e) => ({ value: variables[String(e.name)] }));
    },
    session(on: On) {
      const rows: Array<unknown> = [];

      on("session.append", (_$, e, next) => {
        if (next.origin.plugin !== "engine") {
          rows.push(e);
        }

        return next(e);
      });

      return { appended: () => [...rows] };
    },
  };

  return { test, mock };
}
