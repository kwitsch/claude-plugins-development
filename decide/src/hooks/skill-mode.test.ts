import { describe, expect, it } from "vitest";
import { isQuestionSkill, modeOf, routeSkill } from "./skill-mode.ts";

describe("routeSkill", () => {
  const names = ["resolve-questions", "resolve-questions-interactive", "resolve-questions-headless"].flatMap((n) => [n, `decide:${n}`]);

  for (const mode of ["interactive", "headless"] as const) {
    const target = `decide:resolve-questions-${mode}`;

    for (const name of names) {
      it(`${mode}: ${name} runs ${target}`, () => {
        expect(routeSkill(name, mode) ?? name).toBe(target);
      });
    }
  }

  it("the current variant's own name is left as it is", () => {
    expect(routeSkill("decide:resolve-questions-headless", "headless")).toBeUndefined();
    expect(routeSkill("decide:resolve-questions-interactive", "interactive")).toBeUndefined();
  });

  for (const skill of ["decide-skills:resolve-questions", "decide:headless", "taskflow:decide", "resolve-questions-x", "", 1, undefined]) {
    it(`${JSON.stringify(skill)} is left alone`, () => {
      expect(isQuestionSkill(skill)).toBe(false);
      expect(routeSkill(skill, "headless")).toBeUndefined();
      expect(routeSkill(skill, "interactive")).toBeUndefined();
    });
  }
});

describe("modeOf", () => {
  it("maps headless on and off to the mode words", () => {
    expect(modeOf(true)).toBe("headless");
    expect(modeOf(false)).toBe("interactive");
  });
});
