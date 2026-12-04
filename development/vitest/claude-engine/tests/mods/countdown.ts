import type { On } from "../../index.ts";

export function register(on: On) {
  on("command.run", { command: "countdown" }, ($, e) => {
    let left = Number(e.args);

    const timer: { cancel: () => void } = $.clock.every(1000, () => {
      left -= 1;

      if (left === 0) {
        timer.cancel();

        void $.ui.toast("Time is up");
      }
    });

    return {};
  });
}
