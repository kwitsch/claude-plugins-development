import type { On } from "../../index.ts";

export function register(on: On) {
  on("command.run", { command: "grade" }, async ($, e) => {
    const reply = await $.model.complete({ model: "haiku", system: "Grade the sentence. Start your reply with PASS or FAIL.", prompt: e.args });

    const passed = typeof reply === "object" && reply !== null && "isAnswered" in reply && reply.isAnswered === true && "text" in reply && typeof reply.text === "string" && reply.text.startsWith("PASS");

    return { text: passed ? "Passed" : "Try again" };
  });
}
