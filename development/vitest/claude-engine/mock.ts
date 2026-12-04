import type { Engine } from "./engine.ts";
import type { Data, On } from "./types/hook.ts";

export function buildMock(engineOf: (on: On) => Engine) {
  return {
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
}
