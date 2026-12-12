import type { On } from "claude-code";
import { messageOf } from "./text/chars.js";

/** The key of the bar's switch button (`ui.find`, `ui.press`). */
export const BAR_BUTTON = "headless";

/** What the bar needs from `register.ts` (nothing takes `$`: the engine refuses `$` passed as an argument). */
export type BarDeps = {
  isBatch(): boolean;
  /** Called after the button wrote the flag: a press is no turn that switched headless on. */
  switched(): void;
};

/**
 * What the bar shows.
 *
 * @param isOn - Whether headless is on.
 * @param batch - Whether the session is `claude -p`, where headless is always on and cannot be switched.
 * @returns The status text, the button label (undefined: no button) and the status color.
 */
export function barView(isOn: boolean, batch: boolean) {
  return {
    text: isOn ? "decide: headless ON" : "decide: headless OFF",
    label: batch ? undefined : isOn ? "turn off" : "turn on",
    color: isOn ? ("green" as const) : undefined,
  };
}

/**
 * Registers the headless bar: a row above the prompt (`AbovePrompt`) with the mode and a button that switches it.
 *
 * @param on - The engine's hook registrar.
 * @param deps - What the bar takes from the mod.
 */
export function registerBar(on: On, deps: BarDeps) {
  on("ui.render", { component: "AbovePrompt" }, async function onRenderBar($, e, next) {
    if (e.props.hasSurvey) {
      return next(e);
    }

    try {
      const { Box, Text, Button } = $.ui.resolve(e);
      const batch = deps.isBatch();

      const isOn = batch || (await $.state.get({ plugin: "decide", key: "headless" })).value === true;

      const view = barView(isOn, batch);

      const rest = await next(e);

      const press = async () => {
        try {
          await $.state.set({ plugin: "decide", key: "headless" }, !isOn, { lasts: "transcript" });

          deps.switched();

          $.ui.invalidate("ui.render");
        } catch (error) {
          $.ui.log(`decide: switching headless from the bar failed: ${messageOf(error)}`);
        }
      };

      return Box({
        flexDirection: "column",
        children: [
          Box({
            flexDirection: "row",
            children: [Text({ ...(view.color ? { color: view.color } : { dimColor: true }), children: [`${view.text} `] }), ...(view.label === undefined ? [] : [Button({ key: BAR_BUTTON, label: view.label, onPress: press })])],
          }),
          rest,
        ],
      });
    } catch (error) {
      $.ui.log(`decide: drawing the headless bar failed: ${messageOf(error)}`, { to: "debug" });

      return next(e);
    }
  });
}
