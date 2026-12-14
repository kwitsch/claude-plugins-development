# widget-space

- `mcp__widget-space__set_widget` is a cross-plugin API. Preserve its registration contract, category/kind combinations, owner checks, and checkbox callback shape when changing it.
- Widgets are registered by their owning plugin and persisted independently of plugin source. Built-in toolbar and statusbar spacers are reserved by widget-space and cannot be registered or hidden by consumers.
- The toolbar, statusbar, and infobar are distinct render surfaces. Keep each surface's host component contract and preserve the existing user-provided status-line text.
- Keep the mod entry as the only module using `$` and registering hooks; state and render helpers remain `$`-free.
