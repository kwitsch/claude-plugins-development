import { describe, expect, it } from "vitest";
import { ANSWER, EXCERPT, fakeIo, IDENTITY } from "../../../test/support/fake-io.ts";
import { NOTICE } from "../notices.ts";
import { askUser, EXTRACT_MODEL } from "./ask.ts";

describe("askUser (headless off)", () => {
  it("opens the named markdown file, asks, closes the pane, then submits the answer", async () => {
    const f = fakeIo({ ask: { result: { answers: { [IDENTITY]: "B" } } }, panes: { "/p/plan.md": true } });

    await askUser(f.io, ANSWER, IDENTITY, EXCERPT);

    expect(f.steps).toEqual(["open /p/plan.md", "ask", "close"]);
    expect(f.submitted).toEqual([{ text: `The user answered the open points of your last answer:\n\n- ${IDENTITY}\n  -> B: drop the server\n\nContinue the task with these answers.`, identity: IDENTITY }]);
    expect(f.notified).toEqual([]);
  });

  it("a rejected dialog call still closes the pane and notifies instead of submitting", async () => {
    const f = fakeIo({ ask: new Error("$.ui.ask: no answer"), panes: { "/p/plan.md": true } });

    await askUser(f.io, ANSWER, IDENTITY, EXCERPT);

    expect(f.steps).toEqual(["open /p/plan.md", "ask", "close"]);
    expect(f.submitted).toEqual([]);
    expect(f.notified).toEqual([`${NOTICE.openQuestion}${IDENTITY}`]);
  });

  it("Esc on the dialog (a deny, as observed live) closes the pane and notifies instead of submitting", async () => {
    const f = fakeIo({ ask: { deny: "The user doesn't want to proceed with this tool use." }, panes: { "/p/plan.md": true } });

    await askUser(f.io, ANSWER, IDENTITY, EXCERPT);

    expect(f.steps).toEqual(["open /p/plan.md", "ask", "close"]);
    expect(f.submitted).toEqual([]);
    expect(f.notified).toEqual([`${NOTICE.openQuestion}${IDENTITY}`]);
  });

  it("a deny (no AskUserQuestion tool) notifies", async () => {
    const f = fakeIo({ ask: { deny: "that agent has no tool named AskUserQuestion" } });

    await askUser(f.io, ANSWER, IDENTITY, EXCERPT);

    expect(f.submitted).toEqual([]);
    expect(f.notified.length).toBe(1);
  });

  it("no options found (deterministic and two extraction tries fail): notifies, never asks", async () => {
    const f = fakeIo({ model: { [EXTRACT_MODEL]: ["no json", "still none"] } });

    await askUser(f.io, "Should I go on?", "Should I go on?", "Should I go on?");

    expect(f.models).toEqual([EXTRACT_MODEL, EXTRACT_MODEL]);
    expect(f.asked).toEqual([]);
    expect(f.notified).toEqual([`${NOTICE.openQuestion}Should I go on?`]);
  });

  it("the extraction's second try counts", async () => {
    const f = fakeIo({ model: { [EXTRACT_MODEL]: ["oops", JSON.stringify({ questions: [{ question: "Go on?", options: ["yes", "no"] }] })] }, ask: { result: { answers: { "Go on?": "yes" } } } });

    await askUser(f.io, "Should I go on?", "Should I go on?", "Should I go on?");

    expect(f.submitted[0]?.text).toContain("- Go on?\n  -> yes: yes");
  });
});
