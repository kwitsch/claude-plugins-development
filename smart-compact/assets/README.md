# smart-compact

Compacts the conversation at the right moment instead of at the window's edge.

## Install

```text
/plugin install widget-space@kwitsch-plugins
/plugin install smart-compact@kwitsch-plugins
```

widget-space is a required plugin.

## Features

- **Auto-compact switch:** the built-in auto-compact (`/config`) is switched off at session start and kept off; only when that is not possible (a setting locked by policy) a toast warns instead.
- **Tool `compact`** for skills and the model: queues a compaction for the end of the current turn, then the conversation continues.
- **Cache countdown** as an infobar widget of the widget-space plugin (the dim tail of the prompt's hint line, switch it on, off or reorder it in `/widgets`): `♻️ empty` while no 1-hour prompt cache is known, `♻️ hot` while more than 55 minutes of it are left, then its whole minutes left (`♻️ 54m`). Once the cache lapsed without a compaction it reads `♻️ cold`; after a compaction it reads `compacted` until the next response, then the countdown returns. The context fill is no longer shown here: widget-space ships its own context widgets. Terminal only. widget-space is a required plugin.
- **Cold cache** (`cold_cache`, default 20 %): the idle chat is compacted when its prompt cache has 10 minutes left and the context is at least this full.
- **Weak limit** (`weak_limit`, default 60 %): a turn end compacts when the context is at least this full, also when the main conversation only waits for subagents or background scripts.
- **Hard limit** (`hard_limit`, default 95 %): also checked during a turn, before each model request. When the context is at least this full, the turn is stopped, the conversation is compacted, and it continues by itself. The continuation is a new turn, so a skill that was still running can lose what is scoped to the turn that invoked it (its `allowed-tools` grant, `disallowed-tools`, `effort` and `model`); invoke the skill again if it asks for permission or behaves differently.

Headless runs (`claude -p`, the SDK) follow the same rules, with two differences. The weak limit compacts only when another turn begins after the turn end, because a compaction behind the last answer would leave the run with an empty result. And every stop prints one extra result (`smart-compact: the context limit is reached. ...`) before the real answer, so a script should read the last non-empty result, not the first.

A value of 0 turns a rule off. Set them in `/config` or under `pluginConfigs` in settings.json.
