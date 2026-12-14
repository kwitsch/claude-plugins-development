# widget-space

Mod-only plugin (`src/mod/register.ts`, the only module that touches `$` or calls `on`). Other plugins register widgets through the hidden tool `mcp__widget-space__set_widget`, each in one place (`category`):

- `toolbar`: widget-space's own row of the `AbovePrompt` band: statustexts, buttons and checkboxes.
- `statusbar`: one SGR line appended to the `StatusLine` `text`.
- `infobar`: infotexts appended to the `PromptHint` `tail`.

The toolbar and the statusbar each have one built-in spacer (`widget-space/toolbar-spacer`, `widget-space/statusbar-spacer`), off by default. When it is on, every shown widget after it in the place's order is pushed to the right edge (a `Box({ flexGrow: 1 })` filler, like statusbar's `🐇 N`). Plugins cannot register, replace, hide or count it.

`/widgets` opens a Pane with one tab per place (`Toolbar`, `Statusbar`, `Infobar`). The Pane has three areas (Tabs, Settings, Widgets), lists the widgets in an aligned table and closes with its title bar X. The active tab shows a `Show <Tab>` checkbox that switches its whole place on or off (toolbar and infobar on by default, statusbar off). Each widget can be hidden there and moved up or down; the Toolbar and Statusbar tabs also list their spacer row, switched on or off and moved the same way. A place draws only when it is on and has at least one shown widget with content.

## Hooks (`register.ts`)

- `session.start`:
  - Sets `run.batch = e.isInteractive === false`.
  - Outside batch, `runnerOf($).start()` (see "Built-in statusbar widgets" below), after the restore.
  - Registers the tool (`$.tool.register(SET_SPEC)`) and the command (`$.command.register({ name: "widgets", immediate: true })`). Each is tracked in `reg` and retried at every `turn.start` until it succeeds; the first failure writes one debug line.
  - `ensureRestored` (also run at every `turn.start` until all five keys are restored) calls `restoreKey` once per key with a state-write closure; it copies five `$.store` keys into `$.state`:
    - `hidden` (`readHidden`: array of strings, newest 256, else `[]`) into `widget-space.hidden`.
    - `order` (`readOrder`: array of strings, first 256, else `[]`) into `widget-space.order`.
    - `enabled` (`readEnabled`: an array of only place names, in `CATEGORIES` order without duplicates; anything else is the default `["toolbar", "infobar"]`; `[]` stays `[]`) into `widget-space.enabled`.
    - `spacers` (`readSpacers`: an array of only `toolbar`/`statusbar`, in `SPACER_PLACES` order without duplicates; anything else is `[]`, all spacers off) into `widget-space.spacers`.
    - `separator` (`readSeparator`: `false` only for a stored `false`, anything else is the default on) into `widget-space.separator`.
  - A failed read leaves that key unknown (nothing seeded) until the next `turn.start` retries it. The debug lines are `reading the saved <key> failed, it stays unknown: …` and `restoring the saved <key> failed: …`.
- `session.end` with reason `clear`: `/clear` raises no `session.start` and empties `$.state`, while this module's closures survive. The hook resets the flags first, then keeps the registry (`memory.carry`, read from `$.state` while it is still there; an empty read never replaces a kept one, so a second `/clear` loses nothing), and drops the write chain's copy (`memory.list`, whose version no longer fits). A failed read is a debug line; the flags stay reset. `reseedWidgets` retries a version conflict twice. At the next `turn.start`, outside batch, `afterClear` writes the carried widgets back (`reseedWidgets`: widgets a plugin registered again meanwhile win), then runs the statusbar runner's `start` (`runnerOf($, memory, status)`; its cache is stale). A failure is the debug line `restoring the widgets after /clear failed, retrying at the next turn: …`; `isCleared` stays set, so the next turn retries.
- `turn.complete`, and `session.measure` when `changed` holds `context` or `rateLimits`: outside batch `runnerOf($).tick()` (arms the timer when none runs, then refreshes); `next(e)` always.
- `tool.offer` on `mcp__widget-space__set_widget`: `{ isOffered: false }`.
- `tool.call` on `mcp__widget-space__set_widget`:
  - Runs `parseSetInput(e, next.origin?.plugin)`, then `saveWidget`.
  - Writes are serialized through a promise chain over an in-memory copy of the registry, seeded from `$.state` at the first write. One dispatch reads one snapshot, so a re-read in the same dispatch cannot see an earlier write.
  - Each `upsert` result is written with `$.state.set` as a compare-and-set (`ifVersion` = the version of the copy). On a miss (`isSet: false`) the copy is dropped and the call is denied at once with `the widgets changed under the write, try again`; the next dispatch re-reads and retries.
  - Never calls `next`. A throw is a debug line and a deny.
- `ui.render` on `AbovePrompt`:
  - Draws only when `e.plugin === "widget-space"`, with no survey and not in batch.
  - Reads the derived `rowView` (`render/atoms.ts`) over the atoms `widgets`, `hidden`, `order` and `spacers`. The read subscribes the row to every source, so every write redraws it without `$.ui.invalidate` (host types L4920); `rowItems` runs again only when a source's version moved.
  - Reads `$.state` `enabled` first (`readEnabledPlaces`, the derived `enabledView` = `readEnabled` over the atom; a missing or invalid value is the default). Without `toolbar` it passes to `next`. A throw is the debug line `drawing the row failed: …` and `next(e)`.
  - `rowItems` gives the toolbar widgets in the saved order, plus a `spacer` item at the toolbar spacer's slot when `$.state` `spacers` holds `toolbar` (a source of `rowView`); a row whose only item would be the spacer is empty and draws nothing.
  - `rowTree` (`render/draw.ts`) builds the row through closures over the resolved factories (the `row` closure in `register.ts` gives the frame: round dim border, `paddingX: 1`): one `Box` with a `Text` per part, a `Button` (key `w:<plugin>/<id>`) per button and per checkbox (`rowItems` maps a checkbox to the same `button` item with the label `✔️ <label>` when checked and `✖️ <label>` when not, so `draw.ts` and the Button maker are shared), a `Box({ flexGrow: 1 })` per `spacer` item, and a `Text(" ")` between items.
  - No `$` writes while drawing.
- `ui.render` on `StatusLine`:
  - Not in batch.
  - Draws only when `enabled` holds `statusbar` (off by default); otherwise `text` passes unchanged.
  - `statusText` gives the statusbar statustexts that are not hidden and have parts, in the saved order. Each part is SGR-encoded: bold `1`, dim `2`, then the color 30-37 or gray 90, closed by the reset `\u001b[0m`. Widgets are apart by the tail's dim `·` (`\u001b[2m · \u001b[0m`), or by one plain space when the `separator` setting is off; a spacer never has one next to it.
  - The spacer path: when `spacers` holds `statusbar`, at least one shown statustext with parts sits after the statusbar spacer (`statusSplit`) and `maxRows !== 0`, the hook resolves the factories inside the `try`, then calls `next(e)` with the props unchanged and returns `Box(column)[that node, Box(row)[left Texts, Box({ flexGrow: 1 }), right Texts]]` (`statusTree`; the row alone when `next` returns null or undefined). `text` is not touched on this path. A throw while reading `spacers` or from `$.ui.resolve` falls back to the SGR line; a throw while building the tree is the debug line `drawing the status line failed: …` and returns the `next(e)` node. The tree uses only props declared in `claude-code.d.ts`, never an `undefined` value.
  - Every other case is the SGR path below (the `statusText` line).
  - The line is appended to `text` after a newline, or stands alone when `text` is null or empty. Nothing changes when there is nothing to show or when `maxRows === 0`.
  - The line, the split and the factories are computed inside `try`; `next` is called exactly once on every path, outside it. A throw is the debug line `drawing the status line failed: …`.
- `ui.render` on `PromptHint`:
  - Not in batch.
  - Draws only when `enabled` holds `infobar`; otherwise `tail` passes unchanged.
  - `hintText` gives the infobar infotexts that are not hidden and not empty, joined with `·`. The text is appended to `tail` after `TAIL_GAP` (two spaces), keeping an earlier tail (smart-compact's shape).
  - Sets only `tail`, never `hint`. Calls `next` exactly once and makes no `$` writes. A throw is the debug line `drawing the prompt hint failed: …`.
- `ui.press` (no matcher: widget-space's own presses):
  - `w:` keys run `pressRow` -> `pressWidget` (`registry/press.ts`, over a `PressIo` closure record that `register.ts` builds):
    - A button calls the owner's tool in-frame (`$.tool.call({ ...press.input, tool })`). A deny, an error or a rejection is the transcript line `widget-space: <title> failed: <reason cut to 200>`.
    - A checkbox is flipped first: `flipChecked` decides the new `checked` inside the write chain and writes it through the registry CAS (the row redraws at once through the atoms), then `onChanged.tool` is called in-frame with `{ ...onChanged.input, checked: <new state> }` (tool, input and value come from the flipped entry). A deny, an error or a rejection runs `restoreChecked`, then writes the same transcript line. A flip that fails (CAS miss, state error) writes the line and does not call the owner; a vanished checkbox, a skipped restore and a failed restore are debug lines.
    - A press on a checkbox whose owner call is still running is ignored (a debug line; `pending` in `registry/press.ts`), so the flips, owner calls and restores of one checkbox never overlap and a failed call cannot leave the box and the owner apart.
    - `restoreChecked` writes the previous value back only while the chain's copy still holds the very entry object `flipChecked` wrote (identity), so an owner re-registration during the call, a later press, a removal or a CAS re-seed is never overwritten: the owner's latest registration wins. It relies on `upsert` placing the written object into the list by reference (WARNING comment in `registry/widget-write.ts`).
    - A missing, hidden or other-kind widget, or a tool that is no `mcp__` name, is the debug line `a press on <ref> found no shown button or checkbox`.
  - `m:` keys of a spacer ref (`spacerPlace`: `widget-space/toolbar-spacer`, `widget-space/statusbar-spacer`) run `switchSpacer`: it reads `$.store` `spacers`, applies `flipSpacer`, then calls `$.store.set` and `$.state.set` on `spacers`, so the row, the status line and the Pane redraw. It never touches `hidden`. A failure is the transcript line `widget-space: saving the choice failed: <reason>`.
  - Other `m:` keys run `toggle`: it reads `$.store` `hidden`, applies `toggleHidden`, then calls `$.store.set` and `$.state.set` so the row and the Pane redraw. A failure is the transcript line `widget-space: saving the choice failed: <reason>`.
  - `t:<category>` keys write `$.state` `tab` (`switchTab`). A failure is a debug line; a lost tab switch loses no data.
  - `c:<category>` keys run `switchEnabled`: it reads `$.store` `enabled`, applies `flipEnabled`, then calls `$.store.set` and `$.state.set` on `enabled`, so the checkbox and the affected draw hook redraw. It switches no tab and toggles no widget. A failure is the transcript line `widget-space: saving the choice failed: <reason>`.
  - `s:separator` runs `switchSeparator`: it reads `$.store` `separator`, flips it, then calls `$.store.set` and `$.state.set` on `separator`, so the status line and the Pane redraw. A failure is the transcript line `widget-space: saving the choice failed: <reason>`.
  - `u:` and `d:` keys run `move`: it reads `$.store` `order` and applies `moveRef` over the registry plus the two spacers (`withSpacers`), so a widget can swap with its place's spacer. At an edge there is no write; otherwise it calls `$.store.set` and `$.state.set` on `order`. A failure is the transcript line `widget-space: saving the order failed: <reason>`.
  - Other keys pass to `next`.
  - The Buttons' `onPress` closures only write a debug line: the hook answers `{ element }`, so core never reaches them.
- `command.run` on `widgets`:
  - In batch it answers `the widget menu needs an interactive session.`; the engine adds the `widget-space: ` prefix.
  - Otherwise it calls `$.ui.open({ id: "widget-space-menu", title: "Widgets" })` and answers `{}`.
- `ui.render` on the Pane `widget-space-menu`:
  - Three areas in a column, each a `Box` with a round dim border (`borderStyle: "round"`, `borderDimColor`, `paddingX: 1`) whose first line is a bold `Text` title (`area` maker; the titles are `SETTINGS_TITLE` and `WIDGETS_TITLE` in `layout/areas.ts`; the Tabs area has none, `area` takes `undefined`).
  - Tabs: a row of three Buttons (key `t:<category>`, label = the category with its first letter uppercased: `Toolbar`, `Statusbar`, `Infobar`). The active one has `variant: "primary"`, the others `dimColor`. The derived `menuView` gives the active tab (atom `tab`, initial `toolbar`) and its `menuItems`.
  - Settings: the active tab's checkbox Button (key `c:<category>`, `ENABLE_LABEL` `Show`): `✔️ Show <Label>` when the place is enabled, `✖️ Show <Label>` when not.
  - Widgets: per entry of the active tab (`menuItems`, saved order: its widgets and, in the Toolbar and Statusbar tabs, the place's spacer), one row `Box` per entry (so an arrow can never sit beside another entry's toggle), whose toggle sits in a fixed-width `cell` (`Box({ width, flexShrink: 0 })`, width = the longest toggle label in code points + 4), so the arrows align:
    - toggles (`✔️`/`✖️ <title> (<plugin>)`, key `m:<plugin>/<id>`; the spacer's is `✔️`/`✖️ Spacer (widget-space)`, on or off from `spacers`, not `hidden`);
    - `↑` (key `u:<ref>`), dim when the widget is first;
    - `↓` (key `d:<ref>`), dim when the widget is last.
  - `No widgets registered.` instead of the row when the tab has none (only the Infobar tab can: the other two always list their spacer).
  - There is no Close button: the Pane's title bar X closes it.

## Built-in statusbar widgets

widget-space owns five `statusbar` statustexts and one infobar infotext (plugin `widget-space`, ids `folder`, `branch`, `context`, `five-hour`, `seven-day`), ported from the repo's `statusbar` plugin without its CodeRabbit segment and without its `hideContext` switch. They are written straight into the registry through `saveWidget` (the owner check of `set_widget` does not apply), so they use the same CAS chain and count towards the 8 per plugin and 32 in all (six built-ins).

- `register.ts` has the top-level `runnerOf($, memory, status)` (the engine passes `$` only to top-level functions of the file): `statusRunner(status, closures)` over `$.session.cwd`, `$.session.usage`, `$.clock.now`, `$.store` `limits` (`readLimits`/`saveLimits`), `$.fs.exists`/`$.fs.read`, `saveWidget`, `$.clock.every` and the debug log. `status` (cache, `own` rate-limit stamp, timer, busy flag) lives in `register`'s closure.
- `start` (session start): cancels the old timer, clears the cache (every widget is sent again), refreshes, arms the 10 s timer. `tick` (`turn.complete`, `session.measure`): arms the timer when none runs, then refreshes. Nothing runs in batch. The timer callback only calls the refresh. The only `session.end` hook is the `/clear` one above, which also restarts the runner.
- `refreshStatus` reads cwd, git (`gitBranch` over `$.fs`) and usage, builds `statusWidgets` and saves only the widgets whose JSON differs from the cache (an unchanged widget writes no state, so nothing redraws). The usage it reads is `io.usage()`, which `statusRunner` wraps: it passes through `sharedLimits` (see below), so `refreshStatus` itself is unchanged. A save that is denied or rejects is not cached; the other saves still run and the refresh then throws the first failure. A failed refresh is the debug line `refreshing the statusbar widgets failed: <reason>`, a rejected timer arming `arming the statusbar timer failed: <reason>`. A refresh asked while one runs sets `isDirty` and the running one reads again when it ends (its first read may belong to the old session or cwd).
- Shared limits (`status/limits.ts`): `$.session.usage().rateLimits` is only the last API response of this process, so an idle session re-reads a frozen snapshot while other sessions consume the quota. Sessions of one config dir therefore share their newest 5-hour/7-day reading through the plugin store key `limits` (`{ at, rateLimits }`, `at` = `$.clock.now()` of the stamping session). On every 10 s tick `sharedLimits` shows the freshest of the session's own and the shared reading (by `at`, never by percent: windows reset); an idle session picks up another session's consumption within one tick.
  - Publishing is by freshness only: a session writes only a reading of its own that is newer than the one it just read from the store (stamped when the session first sees its own value change). An adopted value is never re-published, so an idle session never writes. The first snapshot of a process has no stamp (age unknown): it loses to any shared reading and is never published.
  - Shared windows whose `resetsAt` has passed (`<= now`) are dropped, so a session started days later does not show an old value. Spend-limit windows are not shared. With nothing shared the host's `rateLimits` pass through unchanged.
  - The own stamp lives in `StatusState.own`, outside `cache`, and `start` does not reset it (the host snapshot survives `/clear`). A store failure is a debug line (`reading the shared limits failed: …`, `publishing the limits failed: …`) and never fails a refresh.
  - Limit: only sessions on the same machine and config dir that run widget-space publish; consumption from claude.ai web or another machine is not seen (an account-wide fetch is a recorded follow-up, not built).
  - `$.store` keys widget-space uses: `hidden`, `order`, `enabled`, `spacers`, `separator` (restored into `$.state`), `seeded` (read by the seeding only) and `limits` (read and written by `sharedLimits` only).
- Texts and colors are the `statusbar` plugin's (`status/widgets.ts`): `📂 folder` (red outside git), `⎇ branch` (`🌳 ` prefix in a linked worktree; no parts outside git), `🗃️ n%` (green ≤ 60, yellow ≤ 80, red), `🕔 n%` and `🗓️ n%` (green < 80, yellow ≥ 80, red ≥ 90; `0%` without a figure; round half to even).
- A sixth built-in widget is the infobar infotext `context-info` ("Context (infobar)", `contextInfo` in `status/widgets.ts`): `💾 n%` (same rounding, `💾 0%` without a figure, no color), refreshed with the others.
- Default hidden: `DEFAULT_HIDDEN` (`status/seed.ts`) lists refs that start hidden (`widget-space/context-info`). `seedDefaults` runs at the start of a refresh with an empty cache (the first one after `start`, and again after a failed one). A ref not in the `$.store` `seeded` list is appended to `hidden` (`$.store` and `$.state`, written first) and then to `seeded` (written second); a ref already in `seeded` is left alone, so showing the widget again persists. Any store failure rejects the refresh before a widget is saved (debug line `refreshing the statusbar widgets failed: …`), so nothing is drawn unseeded and the next tick retries. `seeded` is only read here, never restored into `$.state`.
- The `statusbar` plugin stays untouched; its line and these widgets are independent.

## Modules (`src/mod/`, all `$`-free)

- `spec.ts`: tool, command and pane names, `SET_SPEC`, `COLORS`.
- `registry/limits.ts`: sizes of parts, text, title, label and input JSON.
- `registry/counts.ts`: the caps per plugin, total and hidden, and `MAX_ORDER`.
- `text.ts`: `clean`, `messageOf`.
- `registry/json.ts`: `Json`, `isObject`, `isPlainObject`.
- `registry/registry.ts`: `Widget`, `refOf` (takes any `{ plugin, id }`), `upsert`, `toggleHidden`, `readHidden`.
- `registry/validate.ts`: `parseSetInput` and every deny text; `press` and `onChanged` are parsed by one `parseCall(f, owner, field)`.
- `registry/press.ts`: `PressIo`, `pressWidget` (button call; checkbox flip, call, restore; `REASON_MAX`), `$`-free over closures.
- `registry/widget-write.ts`: the registry write chain (`saveWidget`, `reseedWidgets`) and the checkbox chain functions `flipChecked`, `restoreChecked`.
- `render/atoms.ts`: the `claude-code` atoms of the six `$.state` keys (initials = the old fallbacks) and the derived draw values `rowView`, `statusView` (`line` + `split`), `hintView`, `menuView` (`tab` + `items`); exports only the derived values, which re-check the stored values (`readEnabled`, `readSpacers`, `isCategory`) like the old readers. Pure descriptions: `register.ts` reads them with `read($, …)`.
- `render/view.ts`: `rowItems` (with the `spacer` item), `menuItems` (with the spacer rows), `statusText` (SGR), `statusSplit` (the parts before and after the statusbar spacer), `hintText`.
- `render/pane.ts`: `PaneMakers` (button, note, row, column, area, cell), `paneTree`: the pane tree over closures `register.ts` builds.
- `render/draw.ts`: `Makers`, `rowTree`, `statusTree`: the tree builders, over closures `register.ts` builds from the resolved factories (no `claude-code` import).
- `layout/places.ts`: `CATEGORIES`, `isCategory`, `readOrder`, `sortByOrder`, `moveRef` (both generic over `{ plugin, id }` entries, so the spacers sort and move like widgets).
- `layout/keys.ts`: `rowKey`, `menuKey`, `moveKey`, `tabKey`, `readKey` (kinds `tab`, `enable`, `row`, `menu`, `move`).
- `status/`: `path.ts`, `git.ts` (`gitBranch`, copied from `statusbar`), `types.ts`, `widgets.ts` (`statusWidgets`, `contextInfo`), `refresh.ts` (`refreshStatus`, `contextPercent`), `seed.ts` (`seedDefaults`, `DEFAULT_HIDDEN`), `limits.ts` (`sharedLimits`, `readReading`, `Window`, `Reading`, `OwnReading`, `LimitsIo`), `run.ts` (`statusRunner`, which wraps `usage` in `sharedLimits`, `newStatusState`, `TICK_MS`).
- `layout/texts.ts`: the menu, pane, batch, empty-tab, checkbox and tail-gap texts.
- `layout/areas.ts`: the Settings and Widgets area titles of the Pane (`SETTINGS_TITLE`, `WIDGETS_TITLE`; the Tabs area has no title).
- `layout/separator.ts`: `readSeparator`, `SEPARATOR_LABEL` (`Separator`).
- `layout/enabled.ts`: `enableKey`, `readEnabled`, `flipEnabled`.
- `layout/spacer.ts`: `Spacer`, `SPACER_PLACES`, `withSpacers`, `readSpacers`, `flipSpacer`, `spacerPlace`.

Folders by responsibility: `registry/` (registering, checking and writing widgets), `render/` (state reads and draw values), `layout/` (places, keys, spacers, texts), `status/` (built-in widgets); the top level keeps `register.ts`, its tests, `spec.ts` and `text.ts`. The contract is `src/types/widget-space.d.ts`, shipped as `plugin/types/index.d.ts`, the default location, so the manifest has no `types` entry.

## Decisions

- Registration is a hidden registered tool, not an `engine.create` noun: there is no repo precedent, and a wrong step unloads the plugin. One upsert tool covers register and update; there is no removal.
- Owner = `next.origin.plugin`. `engine`, `client`, `hook:*`, `widget-space` and a missing origin are no plugin.
- A button's `press.tool` and a checkbox's `onChanged.tool` may only name a tool `mcp__<owner>__<name>` (no `__` in owner or name; the owner may not end with `_`; the name must start with a letter or digit and use only `[A-Za-z0-9_-]`); both go through one parser (`parseCall`) parameterised by the field name. `press.input` may not carry `tool`, `tool_use_id`, `consent`, `agentId` or `requestMeta`; `onChanged.input` may not carry those or `checked` (widget-space sets it; denied at registration instead of silently overwritten, so a misconfigured owner learns early).
- A press or change input (`press.input`, `onChanged.input`) is typed as JSON (`WidgetSpaceJson`) instead of `Record<string, unknown>` (lint `quality/no-unsafe-dictionary-type`) and stored as a JSON round trip.
- Presses run in a `ui.press` hook (in-frame `$.tool.call`), not in `onPress`. `onPress` is core's bottom of the chain and runs after the frame.
- `category` is required, with no default. The allowed pairs:
  - toolbar: statustext, button or checkbox.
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
- The statusbar appends SGR to `StatusLine` `text`, the one prop that may hold SGR; that stays the default path. A Box/Text tree that replaced `text` would drop the user's status line command output; the spacer's tree instead wraps the `next(e)` node (statusbar's CodeRabbit technique, `statusbar/src/mod/register.ts`), so it keeps that output and is used only when an enabled statusbar spacer has shown widgets after it. The widget line stays its own row under the status line command's output.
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
- The spacers are built in and never stored in `widgets`: two constant entries (`widget-space/toolbar-spacer`, `widget-space/statusbar-spacer`) appended in memory (`withSpacers`), so plugins cannot register, replace, hide or count them. `NOT_PLUGINS` already denies the owner `widget-space` and the kind check denies `spacer` (pinned in `registry/validate.test.ts`). One per place by construction; none in the infobar (`tail` is a string).
- A spacer's slot is its ref in the existing `order` list, moved with the existing ↑/↓. Its default slot is the end of its place, so switching it on changes nothing visible until it is moved up. A place whose only shown item is the spacer does not draw.
- Draw hooks read state through `claude-code` atoms and `derive` (`render/atoms.ts`, since 0.5.0; vitest kit 0.53.0 aliases the bare `claude-code` import). The `enabled` gate stays its own read before the derived one, so a disabled place subscribes to `enabled` only. Writes keep `$.state.set`: the `registry/widget-write.ts` CAS chain (several writes per dispatch) and the `$.store` → `$.state` mirrors do not fit `update`.
- `register.ts` stays under the 500-line cap by keeping the tree builders in the `$`-free `render/draw.ts` and the press logic in the `$`-free `registry/press.ts`.
- A checkbox is optimistic: the press flips `checked` in the registry first (the row redraws at once), then tells the owner; a failure restores it, guarded by entry identity so the owner's latest registration wins. The owner pushes state by calling `set_widget` again with the same id and a new `checked` (replace in place). A checkbox's menu label in `/widgets` is the hide state, not `checked`; `menuItems` is kind-agnostic.
- `onChanged` reuses the contract type `WidgetSpacePress` (same `{ tool, input? }` shape); there is no separate `WidgetSpaceOnChanged`.
- A spacer's on/off is its own key `spacers` (`$.store`, mirrored to `$.state`, default `[]`), not `enabled` (its reader is all-or-nothing) and not `hidden` (its inverted default would make "hidden" mean "shown" for two refs). The spacer row reuses the `m:<ref>` key; `onPress` routes spacer refs to `switchSpacer`. No new key kind.
- Known risks (follow-ups):
  - The repo's `statusbar` plugin replaces `text`. If its hook runs after widget-space's, the statusbar widgets vanish.
  - The tail order between smart-compact and widget-space follows the hook chain.

## Tests

- Unit tests sit beside each pure module, and caps are tested on both sides of each edge. Pinned texts:
  - the deny texts in `registry/validate.test.ts`;
  - the checkbox glyph labels `✔️ <label>` / `✖️ <label>` in `render/view.test.ts`, and the checkbox deny texts in `registry/validate.test.ts`;
  - `SET_SPEC` in `spec.test.ts`;
  - the keys in `layout/keys.test.ts`;
  - the SGR codes in `render/view.test.ts`;
  - the `c:` key and the enabled default in `layout/enabled.test.ts`;
  - the spacer refs `widget-space/toolbar-spacer`, `widget-space/statusbar-spacer`, their `Spacer` title and the `spacers` default in `layout/spacer.test.ts`;
  - the spacer labels `✔️ Spacer (widget-space)` / `✖️ Spacer (widget-space)` in `render/view.test.ts`.
- `registry/press.test.ts`: `pressWidget` over a fake `PressIo` (button unchanged, checkbox flip/call/restore, debug lines).
- `render/draw.test.ts`: the tree builders over plain-object makers.
- `render/pane.test.ts`: `paneTree` over plain-object makers (the three areas, the one-row-per-entry table, the empty note, no Close).
- `status/limits.test.ts`: `sharedLimits` and `readReading` over a fake `LimitsIo` with a mutable store and `now` (first sighting, stamp and publish, adopted values never re-published, two sessions converging, the `resetsAt` edge on both sides, spend limits excluded, the two debug texts pinned as literals). `status/run.test.ts` fires the recorded timer callback and shows a store change reaching the saved `five-hour` widget with an unchanged `usage()`.
- `layout/areas.test.ts`: the Settings and Widgets area titles pinned as literals (the only place they are).
- `register.test.ts`: kit tests on `claude-code/testing` (`portable: "error"`), excluded from the root `vitest.config.mts`.
  - The kit's test `$` has no `$.state` noun, so widgets are seeded through the real path: inline kit plugins (`decide`, `jevfort`, `taskflow`) call `set_widget` with literal widgets from their `turn.start`.
  - Hidden refs, the order, the enabled places and the spacers are seeded through the fixture's `store.get` answers (`setup(on, { stored, order, enabled, spacers })`); the store key `spacers` is pinned there.
  - Bottom `ui.render` hooks on `StatusLine` and `PromptHint` in `setup` record the `text` and `tail` widget-space passes on.
  - Presses name the plugin: `ui.press({ plugin: "widget-space", key })`.
  - A test-level `tool.call` stub for `mcp__decide__toggle` records `checked` and `scope` (`checks`), and `setup` records the spec of every `tool.register` event (`specs`), which pins that the registered `set_widget` schema offers the checkbox kind.
- `set-call.test.ts`: plain vitest that drives the `tool.call` hook by hand with `next.origin.plugin` set, since the kit gives test-fired events the origin `engine`. Like jevfort's `own-call-check.test.ts`, it is excluded from oxlint. Its checkbox cases cover the owner update through `set_widget`, the press flip in both states, the failed-call restore, an owner re-registration during the call, two presses at once and a CAS miss on the flip, driving the `ui.press` hook with `element: "w:jevfort/box"`.
- `registry/set-input-type.test.ts`: type cases of `WidgetSpaceSetInput`, checked by `pnpm lint`.
- Before commit: `pnpm lint && pnpm --filter widget-space build && pnpm --filter widget-space test`, then `claude plugin validate widget-space/plugin` and `node development/scripts/check-plugin-layout.ts widget-space`.

## Live check

Procedure: interactive tmux (200x50), the user's settings, `claude --plugin-dir widget-space/plugin --plugin-dir <scratch consumer>`. The scratch consumer (scratchpad, not committed) lists `dependencies: ["widget-space"]` and seeds one widget per place, plus a button bound to its own tool, through `$.tool.call({ tool: "mcp__widget-space__set_widget", ... })` from `session.start` and `turn.start`, retrying until the tool is served. Past runs (Claude Code 2.1.346, 2026-12-13) passed every check below; the dated captures live in the PR history.

Checks:

- `set_widget` is answered `ok` with no permission dialog (auto and default mode); a press on a button runs the owner's tool with none either.
- The toolbar row, the statusbar line (colors, the `·` separators, the spacer split), the infobar tail and the `/widgets` pane (tabs, Show checkbox, hide, move, spacer rows) draw and persist across a new session.
- After `/clear`, the pane lists the widgets again and the places draw at the next turn.
- `claude -p` draws nothing (no `ui.render` run of widget-space) and `/widgets` answers the batch text.

Keys: `C-x Tab` cycles the focus (prompt, each band button, the pane; the pane border turns bright), `Tab` then moves through the pane's buttons, `Enter` presses.

Known behaviour:

- The terminal draws `color: "red"` together with `dim` as dim gray, not red.
- The engine adds the `widget-space: ` prefix to a command's text, so texts carry none.
- The StatusLine chain also holds other plugins (`statusbar` replaces `text`): in some sessions the statusbar line did not draw while the hook ran; the cause (hook order) is not verified.
