# widget-space

Adds a row above the prompt where other plugins show status text and buttons. `/widgets` lets you hide or show each one.

## The row

- One row directly above the prompt. It holds the widgets your installed plugins register, in the order they first registered, one space apart.
- Two kinds of widget:
  - **status text**: a line of strings, each with its own color, bold or dim (for example an effort row `low  medium  high`).
  - **button**: drawn as `[ label ]`. Pressing it runs an action of the plugin that registered it. When the action fails, a transcript line says `widget-space: <title> failed: <reason>`.
- Nothing is drawn in `claude -p` or while a survey holds the band.

## Show or hide widgets: `/widgets`

`/widgets` opens a side pane with one toggle per registered widget: `✔️ <title> (<plugin>)` is shown, `✖️ <title> (<plugin>)` is hidden. Press a toggle to switch it, and `Close` to close the pane. Your choice is saved and applies in every later session and project, also to a widget that is not registered right now. In `claude -p` the command only answers that the menu needs an interactive session.

## For plugin authors

Depend on widget-space (`"dependencies": ["widget-space"]` in your plugin manifest) and register or update a widget from your mod with:

```ts
await $.tool.call({ tool: "mcp__widget-space__set_widget", id: "headless", title: "Headless", kind: "button", label: "Headless ✔️", press: { tool: "mcp__decide__headless", input: { mode: "off" } } });
```

The answer is `{ result: "ok" }` or `{ deny: "set_widget: <reason>" }`. The types are in `types/widget-space.d.ts` (`WidgetSpaceSetInput`, `WidgetSpaceWidget`, `PluginState["widget-space"]`).

| Field   | Kind       | Rule                                                                                                                                                                      |
| ------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`    | both       | `^[a-z0-9][a-z0-9-]{0,31}$`, unique per plugin                                                                                                                            |
| `title` | both       | non-empty, at most 40 characters (the name in `/widgets`)                                                                                                                 |
| `kind`  | both       | `statustext` or `button`                                                                                                                                                  |
| `parts` | statustext | at most 16 of `{ text, color?, bold?, dim? }`; `text` at most 80 characters; `color` one of `black`, `red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `white`, `gray` |
| `label` | button     | non-empty, at most 40 characters                                                                                                                                          |
| `press` | button     | `{ tool, input? }`: `tool` must be one of your own tools, `mcp__<your plugin>__<name>`; `input` a plain JSON object without a `tool` key, at most 4096 characters of JSON |

- The owner of a widget is the calling plugin, taken from the call's origin. A call without a plugin origin (a model call) is denied. A plugin registers at most 8 widgets, the row at most 32.
- A call with an `id` you already registered replaces that widget in place: send the new content the same way. There is no removal; a status text with zero parts draws nothing.
- Texts are cleaned: control characters and line breaks become spaces, and longer texts are cut.
- A press calls your `press.tool` with `press.input` from widget-space's own `ui.press` hook. Serve that tool in a `tool.call` hook of your mod (a tool registered with `$.tool.register`), and update your button from there (new label, next input) by calling `set_widget` again.
- The registry lasts for the session and survives a reload of widget-space. Send your widgets at your own `session.start`. That first call can be refused while widget-space is still registering its tool: retry at the next `turn.start` and on every content change.
- Unknown fields are ignored; the fields of the other kind are dropped.

## Permissions

`set_widget` is registered with `$.tool.register`, so it runs without a permission check. It is hidden from the model, and calls that do not come from a plugin are denied. A button runs only a tool of the plugin that registered it.
