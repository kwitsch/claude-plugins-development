import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import { SET_TOOL_FULL } from "./spec.ts";

const START = { cwd: "/proj", surface: "terminal" as const, isInteractive: true };

type Fixture = { deny?: boolean; stored?: Array<string>; failFirstRegister?: boolean };

function setup(on: On, fx: Fixture = {}) {
  const registered: Array<unknown> = [];
  const commands: Array<unknown> = [];
  const calls: Array<unknown> = [];
  const logs: Array<string> = [];
  const opened: Array<{ id: string; title: unknown }> = [];
  const closed: Array<string> = [];
  const stored: Array<{ key: string; value: unknown }> = [];

  on("tool.register", (_$, e) => {
    registered.push(e.name);

    return fx.failFirstRegister === true && registered.length === 1 ? { deny: "the session is not bound yet" } : { value: { tool: SET_TOOL_FULL } };
  });

  on("command.register", (_$, e) => {
    commands.push(e.name);

    return { value: { command: String(e.name) } };
  });

  on("tool.call", (_$, e, next) => {
    if (e.tool !== "mcp__decide__headless") {
      return next(e);
    }

    calls.push(e["mode"]);

    return fx.deny === true ? { deny: "decide is busy" } : { result: "headless: off" };
  });

  on("ui.log", (_$, e) => {
    logs.push(String(e.text));

    return { value: undefined };
  });

  on("ui.open", (_$, e) => {
    opened.push({ id: String(e.id), title: e.title });

    return { value: { isPlaced: true } };
  });

  on("ui.close", (_$, e) => {
    closed.push(String(e.id));

    return { value: undefined };
  });

  on("store.get", (_$, e, next) => (e.key === "hidden" && fx.stored !== undefined ? { value: fx.stored } : next(e)));

  on("store.set", (_$, e, next) => {
    stored.push({ key: e.key, value: e.value });

    return next(e);
  });

  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  on("turn.start", (_$, e) => ({ turnId: e.turnId }));

  return { registered, commands, calls, logs, opened, closed, stored };
}

test("set_widget is kept out of the model's tool list", async ($) => {
  expect(await $.tool.offer({ tool: SET_TOOL_FULL, provider: { plugin: "widget-space", tier: "user" }, for: "list" })).toEqual({ isOffered: false });
});

test("session.start registers the set_widget tool and the /widgets command", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  expect(w.registered).toEqual(["set_widget"]);
  expect(w.commands).toEqual(["widgets"]);
});

test("a failed tool registration is retried at the next turn start, once it succeeded no more", async ($, on) => {
  const w = setup(on, { failFirstRegister: true });

  await $.session.start(START);

  expect(w.registered).toEqual(["set_widget"]);

  await $.turn.start({ text: "Go.", turnId: "t1" });

  expect(w.registered).toEqual(["set_widget", "set_widget"]);

  await $.turn.start({ text: "Go on.", turnId: "t2" });

  expect(w.registered).toEqual(["set_widget", "set_widget"]);
  expect(w.commands).toEqual(["widgets"]);
});

test("a set_widget call the engine raises (no plugin origin) is denied", async ($, on) => {
  setup(on);

  await $.session.start(START);

  expect(await $.tool.call({ tool: SET_TOOL_FULL, id: "x", title: "X", kind: "statustext", parts: [] })).toEqual({ deny: "set_widget: only plugins can set widgets" });
});
