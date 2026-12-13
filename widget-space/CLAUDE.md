# widget-space

Mod-only plugin (`src/mod/register.ts`, the only module that touches `$` or calls `on`). It owns one row of the AbovePrompt band and fills it with widgets other plugins register through the hidden tool `mcp__widget-space__set_widget`; `/widgets` opens a Pane that hides or shows each widget.

## Hooks (`register.ts`)

- `session.start`: `run.batch = e.isInteractive === false`; registers the tool (`$.tool.register(SET_SPEC)`) and the command (`$.command.register({ name: "widgets", immediate: true })`), each tracked in `reg` and retried at every `turn.start` until it succeeds (first failure: one debug line); reads `$.store` `hidden` (`readHidden`: array of strings, newest 256, else `[]`) into `$.state` `widget-space.hidden`; a failed read leaves the list unknown (nothing seeded).
- `tool.offer` on `mcp__widget-space__set_widget`: `{ isOffered: false }`.
- `tool.call` on `mcp__widget-space__set_widget`: `parseSetInput(e, next.origin?.plugin)`, then `saveWidget`: writes are serialized through a promise chain over an in-memory copy of the registry, seeded once from `$.state` (one dispatch reads one snapshot, so a re-read cannot see an earlier write); each `upsert` result is written with `$.state.set`. Never calls `next`; a throw is a debug line and a deny.
- `ui.render` on `AbovePrompt`: draws only when `e.plugin === "widget-space"`, no survey, not batch; reads both state keys (the read subscribes the row, so every write redraws it without `$.ui.invalidate`); one `Box` row of `Text` per part and a `Button` (key `w:<plugin>/<id>`) per button, a `Text(" ")` between widgets. No `$` writes while drawing.
- `ui.press` (no matcher: widget-space's own presses): `w:` keys call the owner's tool in-frame (`$.tool.call({ ...press.input, tool })`), a deny, an error or a rejection is the transcript line `widget-space: <title> failed: <reason cut to 200>`; `m:` keys toggle (`toggle`: reads `$.store` `hidden`, `toggleHidden`, `$.store.set`, then `$.state.set` so the row and the Pane redraw; a failure is the transcript line `widget-space: saving the choice failed: <reason>`); `m:close` closes the Pane; other keys pass to `next`. The Buttons' `onPress` closures only write a debug line: the hook answers `{ element }` and core never reaches them.
- `command.run` on `widgets`: batch answers `the widget menu needs an interactive session.` (the engine prefixes `widget-space: `); otherwise `$.ui.open({ id: "widget-space-menu", title: "Widgets" })` and `{}`.
- `ui.render` on the Pane `widget-space-menu`: one toggle Button per registered widget (`✔️`/`✖️ <title> (<plugin>)`, key `m:<plugin>/<id>`), `No widgets registered.` when none, then `Close` (`role: "dismiss"`, key `m:close`).

## Modules (`src/mod/`, all `$`-free)

`spec.ts` (tool, command and pane names, `SET_SPEC`, `COLORS`), `limits.ts` (sizes: parts, text, title, label, input JSON), `counts.ts` (per plugin, total, hidden), `text.ts` (`clean`, `messageOf`), `json.ts` (`Json`, `isObject`, `isPlainObject`), `registry.ts` (`Widget`, `refOf`, `upsert`, `toggleHidden`, `readHidden`), `validate.ts` (`parseSetInput`, every deny text), `view.ts` (`rowItems`, `menuItems`, the keys, `readKey`). The contract is `src/types/widget-space.d.ts`, shipped as `plugin/types/widget-space.d.ts`.

## Decisions

- Registration is a hidden registered tool, not an `engine.create` noun (no repo precedent; a wrong step unloads the plugin). One upsert tool covers register and update; no removal.
- Owner = `next.origin.plugin`; `engine`, `client`, `hook:*`, `widget-space` and a missing origin are no plugin. A button may only name a tool `mcp__<owner>__<name>` (no `__` in owner or name); `press.input` may not carry `tool`, `tool_use_id`, `consent`, `agentId` or `requestMeta`.
- `press.input` is typed as JSON (`WidgetSpaceJson`) instead of `Record<string, unknown>` (lint `quality/no-unsafe-dictionary-type`) and stored as a JSON round trip.
- Presses run in a `ui.press` hook (in-frame `$.tool.call`), not in `onPress` (core's bottom of the chain, after the frame).
- Hidden refs persist in `$.store` across sessions and projects; refs of absent widgets are kept.
- Each AbovePrompt hook draws only its own plugin's row (`e.plugin`); `AbovePromptList` stacks the rows.

## Tests

- Unit tests beside each pure module (deny texts pinned in `validate.test.ts`, caps on both sides of each edge).
- `register.test.ts`: kit tests on `claude-code/testing` (`portable: "error"`), excluded from the root `vitest.config.mts`. The kit's test `$` has no `$.state` noun, so widgets are seeded through the real path: inline kit plugins (`decide`, `jevfort`) call `set_widget` with literal widgets from their `turn.start`; hidden refs are seeded through the fixture's `store.get` answer (`setup(on, { stored })`). Presses name the plugin: `ui.press({ plugin: "widget-space", key })`.
- `set-call.test.ts`: plain vitest that drives the `tool.call` hook by hand with `next.origin.plugin` set (the kit gives test-fired events the origin `engine`); excluded from oxlint like jevfort's `own-call-check.test.ts`.
- Before commit: `pnpm lint && pnpm --filter widget-space build && pnpm --filter widget-space test`, then `claude plugin validate widget-space/plugin` and `node development/scripts/check-plugin-layout.ts widget-space`.

## Live check (acceptance 7)

Procedure: interactive, default permission mode, the user's settings (so the built-in sec-default is seated): `claude --plugin-dir widget-space/plugin --plugin-dir <scratch consumer>`. The scratch consumer (scratchpad, not committed) registers a statustext with three colored parts and a button bound to its own tool served at `tool.call`. Checks: (a) the consumer's `set_widget` is answered `ok`, no dialog; (b) the row shows the colored parts and the button; (c) a press runs the consumer's tool with no permission dialog; (d) `/widgets` opens the Pane, hiding the button removes it from the row, and it stays hidden in a new session; (e) `claude -p` draws nothing.

Result (Claude Code 2.1.346, 2026-12-13), tmux 200x50, three interactive sessions: 1 and 2 with the user's settings (they seat auto mode), 3 with `--permission-mode default` to repeat (a) and (c) in default mode; `cc-plugin-sec-default@builtin` was loaded in each:

- (a) Each session logged `ws-consumer: set_widget answered {"result":"ok","text":"ok"} and {"result":"ok","text":"ok"}` at `session.start` (and again after each flip); no permission dialog in any capture, auto or default mode. The Step 3 contingency (`tool.check`) was not needed and not applied.
- (b) One row above the prompt: `low medium high [ Demo ✖️ ]`. ANSI capture: `low` in 256-color 72 (green), `medium` bold in 220 (yellow), `high` in 246: the terminal draws `color: "red"` with `dimColor` as the dim gray, not red. The button label is bold.
- (c) Keys: `C-x Tab` focuses the band with its first button inverted (`[ Demo ✖️ ]`), `Enter` presses it. Log `ws-consumer: flip ran with on`, no permission dialog (auto mode in session 1, default mode in session 3), and the row then showed `[ Demo ✔️ ]`.
- (d) `/widgets` opened the pane with `[ ✔️ Demo status (ws-consumer) ]`, `[ ✔️ Demo button (ws-consumer) ]` and `[ Close ]`. Keys: `C-x Tab` cycles prompt, then each band button, then the pane (its border turns bright, nothing is inverted yet); `Tab` then moves through the pane's buttons, `Enter` presses. After the press the label read `✖️ Demo button (ws-consumer)` and the row showed `low medium high` without the button. Session 2 (new process, same command): the row still showed `low medium high` without the button. Session 3 turned it back on through the pane (`✔️ Demo button (ws-consumer)`) and the button returned to the row.
- (e) `claude -p … "/widgets"` printed `widget-space: widget-space: the widget menu needs an interactive session.`: the engine adds its own `widget-space: ` prefix to the command text, so the text's own prefix appears twice. Fixed afterwards: the text no longer carries its own prefix. Its debug log has no `ui.render` hook run of widget-space (0 against 12-24 in the interactive sessions) and no `drawing the row` line (that string is not logged in interactive runs either), while `set_widget` still answered `ok`.
