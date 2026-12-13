# widget-space

Mod-only plugin (`src/mod/register.ts`, the only module that touches `$` or calls `on`). Other plugins register widgets through the hidden tool `mcp__widget-space__set_widget`, each in one place (`category`):

- `toolbar`: widget-space's own row of the `AbovePrompt` band.
- `statusbar`: one SGR line appended to the `StatusLine` `text`.
- `infobar`: infotexts appended to the `PromptHint` `tail`.

`/widgets` opens a Pane with one tab per place (`Toolbar`, `Statusbar`, `Infobar`). The active tab shows a `Show <Tab>` checkbox that switches its whole place on or off (toolbar and infobar on by default, statusbar off). Each widget can be hidden there and moved up or down. A place draws only when it is on and has at least one shown widget with content.

## Hooks (`register.ts`)

- `session.start`:
  - Sets `run.batch = e.isInteractive === false`.
  - Outside batch, `runnerOf($).start()` (see "Built-in statusbar widgets" below), after the restore.
  - Registers the tool (`$.tool.register(SET_SPEC)`) and the command (`$.command.register({ name: "widgets", immediate: true })`). Each is tracked in `reg` and retried at every `turn.start` until it succeeds; the first failure writes one debug line.
  - `ensureRestored` (also run at every `turn.start` until all three keys are restored) calls `restoreKey` once per key with a state-write closure; it copies three `$.store` keys into `$.state`:
    - `hidden` (`readHidden`: array of strings, newest 256, else `[]`) into `widget-space.hidden`.
    - `order` (`readOrder`: array of strings, first 256, else `[]`) into `widget-space.order`.
    - `enabled` (`readEnabled`: an array of only place names, in `CATEGORIES` order without duplicates; anything else is the default `["toolbar", "infobar"]`; `[]` stays `[]`) into `widget-space.enabled`.
  - A failed read leaves that key unknown (nothing seeded) until the next `turn.start` retries it. The debug lines are `reading the saved <key> failed, it stays unknown: …` and `restoring the saved <key> failed: …`.
- `turn.complete`, and `session.measure` when `changed` holds `context` or `rateLimits`: outside batch `runnerOf($).tick()` (arms the timer when none runs, then refreshes); `next(e)` always.
- `tool.offer` on `mcp__widget-space__set_widget`: `{ isOffered: false }`.
- `tool.call` on `mcp__widget-space__set_widget`:
  - Runs `parseSetInput(e, next.origin?.plugin)`, then `saveWidget`.
  - Writes are serialized through a promise chain over an in-memory copy of the registry, seeded from `$.state` at the first write. One dispatch reads one snapshot, so a re-read in the same dispatch cannot see an earlier write.
  - Each `upsert` result is written with `$.state.set` as a compare-and-set (`ifVersion` = the version of the copy). On a miss (`isSet: false`) the copy is dropped and the call is denied at once with `the widgets changed under the write, try again`; the next dispatch re-reads and retries.
  - Never calls `next`. A throw is a debug line and a deny.
- `ui.render` on `AbovePrompt`:
  - Draws only when `e.plugin === "widget-space"`, with no survey and not in batch.
  - Reads the three state keys `widgets`, `hidden` and `order`. The read subscribes the row, so every write redraws it without `$.ui.invalidate` (host types L4920).
  - Reads `$.state` `enabled` first (`readEnabledPlaces`; a missing value is the default). Without `toolbar` it passes to `next`. A throw is the debug line `drawing the row failed: …` and `next(e)`.
  - `rowItems` gives the toolbar widgets in the saved order. The row is one `Box` with a `Text` per part, a `Button` (key `w:<plugin>/<id>`) per button, and a `Text(" ")` between widgets.
  - No `$` writes while drawing.
- `ui.render` on `StatusLine`:
  - Not in batch.
  - Draws only when `enabled` holds `statusbar` (off by default); otherwise `text` passes unchanged.
  - `statusText` gives the statusbar statustexts that are not hidden and have parts, in the saved order. Each part is SGR-encoded: bold `1`, dim `2`, then the color 30-37 or gray 90, closed by the reset `\u001b[0m`. Widgets are a space apart.
  - The line is appended to `text` after a newline, or stands alone when `text` is null or empty. Nothing changes when there is nothing to show or when `maxRows === 0`.
  - The line is computed inside `try`; `next` is called exactly once, outside it. A throw is the debug line `drawing the status line failed: …`.
- `ui.render` on `PromptHint`:
  - Not in batch.
  - Draws only when `enabled` holds `infobar`; otherwise `tail` passes unchanged.
  - `hintText` gives the infobar infotexts that are not hidden and not empty, joined with `·`. The text is appended to `tail` after `TAIL_GAP` (two spaces), keeping an earlier tail (smart-compact's shape).
  - Sets only `tail`, never `hint`. Calls `next` exactly once and makes no `$` writes. A throw is the debug line `drawing the prompt hint failed: …`.
- `ui.press` (no matcher: widget-space's own presses):
  - `w:` keys call the owner's tool in-frame (`$.tool.call({ ...press.input, tool })`). A deny, an error or a rejection is the transcript line `widget-space: <title> failed: <reason cut to 200>`.
  - `m:` keys run `toggle`: it reads `$.store` `hidden`, applies `toggleHidden`, then calls `$.store.set` and `$.state.set` so the row and the Pane redraw. A failure is the transcript line `widget-space: saving the choice failed: <reason>`.
  - `t:<category>` keys write `$.state` `tab` (`switchTab`). A failure is a debug line; a lost tab switch loses no data.
  - `c:<category>` keys run `switchEnabled`: it reads `$.store` `enabled`, applies `flipEnabled`, then calls `$.store.set` and `$.state.set` on `enabled`, so the checkbox and the affected draw hook redraw. It switches no tab and toggles no widget. A failure is the transcript line `widget-space: saving the choice failed: <reason>`.
  - `u:` and `d:` keys run `move`: it reads `$.store` `order` and applies `moveRef`. At an edge there is no write; otherwise it calls `$.store.set` and `$.state.set` on `order`. A failure is the transcript line `widget-space: saving the order failed: <reason>`.
  - `m:close` closes the Pane; other keys pass to `next`.
  - The Buttons' `onPress` closures only write a debug line: the hook answers `{ element }`, so core never reaches them.
- `command.run` on `widgets`:
  - In batch it answers `the widget menu needs an interactive session.`; the engine adds the `widget-space: ` prefix.
  - Otherwise it calls `$.ui.open({ id: "widget-space-menu", title: "Widgets" })` and answers `{}`.
- `ui.render` on the Pane `widget-space-menu`:
  - A tab row of three Buttons (key `t:<category>`, label = the category with its first letter uppercased: `Toolbar`, `Statusbar`, `Infobar`). The active one has `variant: "primary"`, the others `dimColor`. `readTab` reads the active tab from `$.state` `tab`, default `toolbar`.
  - Under the tab row, the active tab's checkbox Button (key `c:<category>`, `ENABLE_LABEL` `Show`): `✔️ Show <Label>` when the place is enabled, `✖️ Show <Label>` when not.
  - Per widget of the active tab (`menuItems`, saved order), a row of three Buttons:
    - the toggle (`✔️`/`✖️ <title> (<plugin>)`, key `m:<plugin>/<id>`);
    - `↑` (key `u:<ref>`), dim when the widget is first;
    - `↓` (key `d:<ref>`), dim when the widget is last.
  - `No widgets registered.` when the tab has none.
  - Then `Close` (`role: "dismiss"`, key `m:close`).

## Built-in statusbar widgets

widget-space owns five `statusbar` statustexts and one infobar infotext (plugin `widget-space`, ids `folder`, `branch`, `context`, `five-hour`, `seven-day`), ported from the repo's `statusbar` plugin without its CodeRabbit segment and without its `hideContext` switch. They are written straight into the registry through `saveWidget` (the owner check of `set_widget` does not apply), so they use the same CAS chain and count towards the 8 per plugin and 32 in all (six built-ins).

- `register.ts` has the top-level `runnerOf($, memory, status)` (the engine passes `$` only to top-level functions of the file): `statusRunner(status, closures)` over `$.session.cwd`, `$.session.usage`, `$.fs.exists`/`$.fs.read`, `saveWidget`, `$.clock.every` and the debug log. `status` (cache, timer, busy flag) lives in `register`'s closure.
- `start` (session start): cancels the old timer, clears the cache (every widget is sent again), refreshes, arms the 10 s timer. `tick` (`turn.complete`, `session.measure`): arms the timer when none runs, then refreshes. Nothing runs in batch. The timer callback only calls the refresh. There is no `session.end` hook: no session end is followed by another one without a `session.start`.
- `refreshStatus` reads cwd, git (`gitBranch` over `$.fs`) and usage, builds `statusWidgets` and saves only the widgets whose JSON differs from the cache (an unchanged widget writes no state, so nothing redraws). A save that is denied or rejects is not cached; the other saves still run and the refresh then throws the first failure. A failed refresh is the debug line `refreshing the statusbar widgets failed: <reason>`, a rejected timer arming `arming the statusbar timer failed: <reason>`. A refresh asked while one runs sets `isDirty` and the running one reads again when it ends (its first read may belong to the old session or cwd).
- Texts and colors are the `statusbar` plugin's (`status/widgets.ts`): `📂 folder` (red outside git), `⎇ branch` (`🌳 ` prefix in a linked worktree; no parts outside git), `🗃️ n%` (green ≤ 60, yellow ≤ 80, red), `🕔 n%` and `🗓️ n%` (green < 80, yellow ≥ 80, red ≥ 90; `0%` without a figure; round half to even).
- A sixth built-in widget is the infobar infotext `context-info` ("Context (infobar)", `contextInfo` in `status/widgets.ts`): `💾 n%` (same rounding, `💾 0%` without a figure, no color), refreshed with the others.
- Default hidden: `DEFAULT_HIDDEN` (`status/seed.ts`) lists refs that start hidden (`widget-space/context-info`). `seedDefaults` runs at the start of a refresh with an empty cache (the first one after `start`, and again after a failed one). A ref not in the `$.store` `seeded` list is appended to `hidden` (`$.store` and `$.state`, written first) and then to `seeded` (written second); a ref already in `seeded` is left alone, so showing the widget again persists. Any store failure rejects the refresh before a widget is saved (debug line `refreshing the statusbar widgets failed: …`), so nothing is drawn unseeded and the next tick retries. `seeded` is only read here, never restored into `$.state`.
- The `statusbar` plugin stays untouched; its line and these widgets are independent.

## Modules (`src/mod/`, all `$`-free)

- `spec.ts`: tool, command and pane names, `SET_SPEC`, `COLORS`.
- `limits.ts`: sizes of parts, text, title, label and input JSON.
- `counts.ts`: the caps per plugin, total and hidden, and `MAX_ORDER`.
- `text.ts`: `clean`, `messageOf`.
- `json.ts`: `Json`, `isObject`, `isPlainObject`.
- `registry.ts`: `Widget`, `refOf`, `upsert`, `toggleHidden`, `readHidden`.
- `validate.ts`: `parseSetInput` and every deny text.
- `view.ts`: `rowItems`, `menuItems`, `statusText` (SGR), `hintText`.
- `layout/places.ts`: `CATEGORIES`, `isCategory`, `readOrder`, `sortByOrder`, `moveRef`.
- `layout/keys.ts`: `CLOSE_KEY`, `rowKey`, `menuKey`, `moveKey`, `tabKey`, `readKey` (kinds `close`, `tab`, `enable`, `row`, `menu`, `move`).
- `status/`: `path.ts`, `git.ts` (`gitBranch`, copied from `statusbar`), `types.ts`, `widgets.ts` (`statusWidgets`, `contextInfo`), `refresh.ts` (`refreshStatus`, `contextPercent`), `seed.ts` (`seedDefaults`, `DEFAULT_HIDDEN`), `run.ts` (`statusRunner`, `newStatusState`, `TICK_MS`).
- `layout/texts.ts`: the menu, pane, batch, empty-tab, checkbox and tail-gap texts.
- `layout/enabled.ts`: `enableKey`, `readEnabled`, `flipEnabled`.

The `layout/` subfolder keeps `src/mod/` under the lint caps on files per directory and exports per module. The contract is `src/types/widget-space.d.ts`, shipped as `plugin/types/widget-space.d.ts`.

## Decisions

- Registration is a hidden registered tool, not an `engine.create` noun: there is no repo precedent, and a wrong step unloads the plugin. One upsert tool covers register and update; there is no removal.
- Owner = `next.origin.plugin`. `engine`, `client`, `hook:*`, `widget-space` and a missing origin are no plugin.
- A button may only name a tool `mcp__<owner>__<name>` (no `__` in owner or name; the owner may not end with `_`; the name must start with a letter or digit and use only `[A-Za-z0-9_-]`). `press.input` may not carry `tool`, `tool_use_id`, `consent`, `agentId` or `requestMeta`.
- `press.input` is typed as JSON (`WidgetSpaceJson`) instead of `Record<string, unknown>` (lint `quality/no-unsafe-dictionary-type`) and stored as a JSON round trip.
- Presses run in a `ui.press` hook (in-frame `$.tool.call`), not in `onPress`. `onPress` is core's bottom of the chain and runs after the frame.
- `category` is required, with no default. The allowed pairs:
  - toolbar: statustext or button.
  - statusbar: statustext.
  - infobar: infotext, one plain `text`, cleaned and cut to 80. An empty text draws nothing.
- The ref stays `<plugin>/<id>`, without the category:
  - Ids are unique per plugin across places.
  - Re-registering an id under another category moves the widget. It keeps its ref, hidden state and order slot.
  - The caps (8 per plugin, 32 total) count across all places.
- Hidden refs persist in `$.store` `hidden` across sessions and projects; refs of absent widgets are kept.
- The order:
  - One list of refs over all places, in `$.store` `order` and mirrored to `$.state` `order`.
  - Capped at 256, keeping the front.
  - Refs of absent widgets are kept after the present ones. Widgets not in the list follow in registration order.
  - A move swaps with the nearest widget of the same category. At an edge it is a no-op, and the arrow is drawn dim, not removed.
- The statusbar appends SGR to `StatusLine` `text`, the one prop that may hold SGR. A Box/Text tree would replace the user's status line command output.
- The hint tail follows smart-compact: only `tail`, a two-space gap, the `·` joiner, `next` once. Unlike smart-compact, the hook reads `$.state` while drawing. Such a read subscribes the instance (host types L4920), so no `$.ui.invalidate` is needed.
- Each AbovePrompt hook draws only its own plugin's row (`e.plugin`); `AbovePromptList` stacks the rows.
- The category values, renamed before the first release (no aliases; old names are denied):

  | Value                         | Tab label   | Engine component |
  | ----------------------------- | ----------- | ---------------- |
  | `toolbar` (was `AbovePrompt`) | `Toolbar`   | `AbovePrompt`    |
  | `statusbar` (was `Statusbar`) | `Statusbar` | `StatusLine`     |
  | `infobar` (was `PromptHint`)  | `Infobar`   | `PromptHint`     |

- Tab labels are derived (first letter uppercased), not mapped.
- The enabled places persist in `$.store` `enabled`, mirrored to `$.state` `enabled`, like `hidden` and `order`. Missing or invalid is the default `["toolbar", "infobar"]`; `[]` is a valid "all off". The gate sits in the three draw hooks; "has shown widgets" is the builders' existing empty result.
- The pane keeps listing a disabled place's widgets (they can still be hidden and ordered).
- Known risks (follow-ups):
  - The repo's `statusbar` plugin replaces `text`. If its hook runs after widget-space's, the statusbar widgets vanish.
  - The tail order between smart-compact and widget-space follows the hook chain.

## Tests

- Unit tests sit beside each pure module, and caps are tested on both sides of each edge. Pinned texts:
  - the deny texts in `validate.test.ts`;
  - `SET_SPEC` in `spec.test.ts`;
  - the keys in `layout/keys.test.ts`;
  - the SGR codes in `view.test.ts`;
  - the `c:` key and the enabled default in `layout/enabled.test.ts`.
- `register.test.ts`: kit tests on `claude-code/testing` (`portable: "error"`), excluded from the root `vitest.config.mts`.
  - The kit's test `$` has no `$.state` noun, so widgets are seeded through the real path: inline kit plugins (`decide`, `jevfort`, `taskflow`) call `set_widget` with literal widgets from their `turn.start`.
  - Hidden refs, the order and the enabled places are seeded through the fixture's `store.get` answers (`setup(on, { stored, order, enabled })`).
  - Bottom `ui.render` hooks on `StatusLine` and `PromptHint` in `setup` record the `text` and `tail` widget-space passes on.
  - Presses name the plugin: `ui.press({ plugin: "widget-space", key })`.
- `set-call.test.ts`: plain vitest that drives the `tool.call` hook by hand with `next.origin.plugin` set, since the kit gives test-fired events the origin `engine`. Like jevfort's `own-call-check.test.ts`, it is excluded from oxlint.
- `set-input-type.test.ts`: type cases of `WidgetSpaceSetInput`, checked by `pnpm lint`.
- Before commit: `pnpm lint && pnpm --filter widget-space build && pnpm --filter widget-space test`, then `claude plugin validate widget-space/plugin` and `node development/scripts/check-plugin-layout.ts widget-space`.

## Live check (acceptance 7)

Procedure: interactive, default permission mode, the user's settings (so the built-in sec-default is seated): `claude --plugin-dir widget-space/plugin --plugin-dir <scratch consumer>`. The scratch consumer (scratchpad, not committed) registers a statustext with three colored parts and a button bound to its own tool served at `tool.call`. Checks: (a) the consumer's `set_widget` is answered `ok`, no dialog; (b) the row shows the colored parts and the button; (c) a press runs the consumer's tool with no permission dialog; (d) `/widgets` opens the Pane, hiding the button removes it from the row, and it stays hidden in a new session; (e) `claude -p` draws nothing.

Result (Claude Code 2.1.346, 2026-12-13), tmux 200x50, three interactive sessions: 1 and 2 with the user's settings (they seat auto mode), 3 with `--permission-mode default` to repeat (a) and (c) in default mode; `cc-plugin-sec-default@builtin` was loaded in each:

- (a) Each session logged `ws-consumer: set_widget answered {"result":"ok","text":"ok"} and {"result":"ok","text":"ok"}` at `session.start` (and again after each flip); no permission dialog in any capture, auto or default mode. The Step 3 contingency (`tool.check`) was not needed and not applied.
- (b) One row above the prompt: `low medium high [ Demo ✖️ ]`. ANSI capture: `low` in 256-color 72 (green), `medium` bold in 220 (yellow), `high` in 246: the terminal draws `color: "red"` with `dimColor` as the dim gray, not red. The button label is bold.
- (c) Keys: `C-x Tab` focuses the band with its first button inverted (`[ Demo ✖️ ]`), `Enter` presses it. Log `ws-consumer: flip ran with on`, no permission dialog (auto mode in session 1, default mode in session 3), and the row then showed `[ Demo ✔️ ]`.
- (d) `/widgets` opened the pane with `[ ✔️ Demo status (ws-consumer) ]`, `[ ✔️ Demo button (ws-consumer) ]` and `[ Close ]`. Keys: `C-x Tab` cycles prompt, then each band button, then the pane (its border turns bright, nothing is inverted yet); `Tab` then moves through the pane's buttons, `Enter` presses. After the press the label read `✖️ Demo button (ws-consumer)` and the row showed `low medium high` without the button. Session 2 (new process, same command): the row still showed `low medium high` without the button. Session 3 turned it back on through the pane (`✔️ Demo button (ws-consumer)`) and the button returned to the row.
- (e) `claude -p … "/widgets"` printed `widget-space: widget-space: the widget menu needs an interactive session.`: the engine adds its own `widget-space: ` prefix to the command text, so the text's own prefix appears twice. Fixed afterwards: the text no longer carries its own prefix. Its debug log has no `ui.render` hook run of widget-space (0 against 12-24 in the interactive sessions) and no `drawing the row` line (that string is not logged in interactive runs either), while `set_widget` still answered `ok`.

## Live check: places, tabs and order (acceptance 5)

Procedure: as above. A scratch consumer (scratchpad, not committed) registers:

- two AbovePrompt statustexts: `row-a` green, `row-b` blue bold;
- one Statusbar statustext: `load ` red, then `plain` unstyled;
- two PromptHint infotexts: `a` and `b`.

The user's installed smart-compact was loaded, so its tail was on screen next to the widget tail.

Checks:

- (a) The AbovePrompt row draws as before.
- (b) The Statusbar line shows under the status line command's output, with its colors. Recorded: whether the unstyled part after the reset loses the engine's dim.
- (c) The infotexts show as the dim tail `a · b`, beside smart-compact's tail.
- (d) `/widgets` shows three tabs with the active one highlighted; ↑/↓ reorder the row; the order survives a new session; the checkbox hides as before.
- (e) `claude -p` draws nothing.

Result (Claude Code 2.1.346, 2026-12-13), tmux 200x50:

- (a) The row drew `row-a row-b` in the registration order: `row-a` in 256-color 72 (green), `row-b` bold in 68 (blue). Matches the earlier row.
- (b) Not drawn. The StatusLine hook ran in every interactive render (`key=site:status-line` settled), but neither `load` nor `plain` appeared under the status line command's output in any capture, so the colors and the dim could not be checked. The cause is not established (the status line may be replaced after this hook by another plugin's status line; not verified). No README line was added, since no color loss was seen.
- (c) The hint tail drew `a · b` after the widget text, followed by the existing tail `context 7% • cache 59m`. With Hint A hidden the tail read `b`.
- (d) `/widgets` shows `[ AbovePrompt ][ Statusbar ][ PromptHint ]` with `AbovePrompt` inverted-bold when focused. `Statusbar` lists `[ ✔️ Load (ws-consumer) ]`; `PromptHint` lists `[ ✔️ Hint A (ws-consumer) ]` and `[ ✔️ Hint B (ws-consumer) ]`. `↑` on `Row B` made the row draw `row-b row-a`; a new session with the same command drew `row-b row-a`. Unchecking `Hint A` left the tail `· b`.
- (e) `claude -p "hi"` (the prompt must come before `--debug`, which takes an optional filter): the debug log has 0 widget-space `ui.render` runs and 0 status or hint renders, and no `drawing` line; the consumer's `set_widget` calls were answered `ok`.

One stray `Enter` during (d) pressed another plugin's button; it was restored at once.

## Live check: renamed places and render switches (acceptance 6)

Procedure: as above. A scratch consumer (scratchpad, not committed) registers one widget per place:

- `toolbar`: a statustext `row-a` green;
- `statusbar`: a statustext `load ` red, then `plain` unstyled;
- `infobar`: an infotext `a` (`Hint A`).

Checks:

- (a) `/widgets` shows `[ Toolbar ][ Statusbar ][ Infobar ]`, then `✔️ Show Toolbar`.
- (b) Fresh store: the toolbar row and the infobar tail draw; no statusbar line.
- (c) Checking `Show Statusbar` makes the statusbar line appear (or it still does not draw, as in the earlier check (b)); unchecking `Show Toolbar` removes the row; both choices survive a new session.
- (d) Hiding every infobar widget while infobar is enabled leaves no widget-space tail.

Result (Claude Code 2.1.346, 2026-12-13), tmux 200x50, two interactive sessions with the user's settings:

- (a) `/widgets` opened the pane with `[ Toolbar ][ Statusbar ][ Infobar ]`, then `[ ✔️ Show Toolbar ]`, `[ ✔️ Row (ws-consumer) ][ ↑ ][ ↓ ]` and `[ Close ]`. The Statusbar tab read `[ ✖️ Show Statusbar ]`, so the store held the defaults. Keys: `C-x Tab` until the pane border turns bright (256-color 153), then `Tab` moves the inverted focus, `Enter` presses.
- (b) The consumer's three `set_widget` calls were answered `{"result":"ok","text":"ok"}`. The row drew `row-a` in 256-color 72 (green); the hint tail drew `a` (246, dim) before smart-compact's `context 0%`; no `load` or `plain` anywhere on screen.
- (c) After `Show Statusbar` the label read `✔️ Show Statusbar`, but the statusbar line still did not draw: the StatusLine hook chain (`widget-space`, `jevfort`, `decide`, `smart-compact`, `statusbar`) settled again after the press, and no capture showed `load` or `plain`. The user's `statusbar` plugin runs after widget-space in that chain and may replace the line (not verified). After `Show Toolbar` the label read `✖️ Show Toolbar` and the row `row-a` disappeared. Session 2 (new process, same command): no `row-a`; `/widgets` showed `✖️ Show Toolbar` and `✔️ Show Statusbar`.
- (d) Session 2, Infobar tab `[ ✔️ Show Infobar ]`: pressing `Hint A` turned it to `✖️ Hint A (ws-consumer)` and the hint line read `PR #249 · context 0%`, with no widget-space tail and no stray separator. Afterwards `Hint A`, `Show Statusbar` (off) and `Show Toolbar` (on) were set back to the defaults; `row-a` and the tail `a` returned.
