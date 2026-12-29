# smart-compact

Compacts the conversation at the right moment instead of at the window's edge.

## Install

```text
/plugin install widget-space@kwitsch-plugins
/plugin install smart-compact@kwitsch-plugins
```

widget-space is a required plugin.

## Features

- **Built-in auto-compact:** an interactive session switches it off for its own process, without changing your settings; a toast warns when that is not possible. A headless run uses it (see below) and therefore switches the `autoCompact` setting on, permanently, when it is off and a weak or hard limit is set.
- **Tool `compact`** for skills and the model: queues a compaction for the end of the current turn, then the conversation continues.
- **Cache countdown** as an infobar widget of the widget-space plugin (the dim tail of the prompt's hint line, switch it on, off or reorder it in `/widgets`): `♻️ empty` while no 1-hour prompt cache is known, `♻️ hot` while more than 55 minutes of it are left, then its whole minutes left (`♻️ 54m`). Once the cache lapsed without a compaction it reads `♻️ cold`; after a compaction it reads `compacted` until the next response, then the countdown returns. The context fill is no longer shown here: widget-space ships its own context widgets. Terminal only. widget-space is a required plugin.
- **Cold cache** (`cold_cache`, default 20 %): the idle chat is compacted when its prompt cache has 10 minutes left and the context is at least this full.
- **Weak limit** (`weak_limit`, default 60 %): a turn end compacts when the context is at least this full, also when the main conversation only waits for subagents or background scripts.
- **Hard limit** (`hard_limit`, default 95 %): also checked during a turn, before each model request. When the context is at least this full, the turn is stopped, the conversation is compacted, and it continues by itself. The continuation is a new turn, so a skill that was still running can lose what is scoped to the turn that invoked it (its `allowed-tools` grant, `disallowed-tools`, `effort` and `model`); invoke the skill again if it asks for permission or behaves differently.

Headless runs (`claude -p`, the SDK) follow the same limits through the built-in auto-compact, which compacts inside the turn: nothing is stopped and the output does not change. The hard limit counts during a turn. The weak and the cold-cache limit count before the first request of the next turn, so nothing is compacted after the last answer. The tool `compact` compacts before the next step and ignores its instructions. While subagents run, only the hard limit counts, because the built-in auto-compact applies the same limit to them. An auto-compact window you set yourself is kept. The built-in auto-compact measures against a slightly smaller window and has its own upper limit, so it can compact somewhat earlier than the percentage says.

A value of 0 turns a rule off. Set them in `/config` or under `pluginConfigs` in settings.json.
