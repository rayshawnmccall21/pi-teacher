import { describe, expect, it } from "vitest";
import {
  GOVERNOR_WINDOW,
  MIN_SAMPLES,
  TARGET_SUCCESS,
  dialDirective,
  gainFromOutcome,
  governorLine,
  nextDial,
  rollingSuccess,
  type Outcome,
} from "../src/governor.js";

function outcomes(...successes: number[]): Outcome[] {
  return successes.map((success, index) => ({
    topic: "closures",
    success,
    at: `2026-07-0${String(index + 1)}T00:00:00.000Z`,
  }));
}

describe("constants", () => {
  it("targets the Rosenshine ~80% success rate", () => {
    expect(TARGET_SUCCESS).toBe(0.8);
    expect(GOVERNOR_WINDOW).toBe(8);
    expect(MIN_SAMPLES).toBe(3);
  });
});

describe("rollingSuccess", () => {
  it("returns null with fewer than MIN_SAMPLES outcomes", () => {
    expect(rollingSuccess({ outcomes: [] })).toBeNull();
    expect(rollingSuccess({ outcomes: outcomes(1, 1) })).toBeNull();
  });

  it("averages all outcomes inside the window", () => {
    expect(rollingSuccess({ outcomes: outcomes(1, 0.5, 0) })).toBeCloseTo(0.5);
  });

  it("only counts the most recent window outcomes", () => {
    const nineOutcomes = outcomes(0, 1, 1, 1, 1, 1, 1, 1, 1);
    expect(rollingSuccess({ outcomes: nineOutcomes })).toBe(1);
  });

  it("honours a custom window", () => {
    expect(rollingSuccess({ outcomes: outcomes(0, 0, 1, 1, 1), window: 3 })).toBe(1);
  });
});

describe("nextDial", () => {
  it("holds steady with no rolling signal", () => {
    expect(nextDial({ rolling: null })).toBe("steady");
  });

  it("goes harder above 0.9", () => {
    expect(nextDial({ rolling: 0.91 })).toBe("harder");
    expect(nextDial({ rolling: 0.9 })).toBe("steady");
  });

  it("goes easier below 0.7", () => {
    expect(nextDial({ rolling: 0.69 })).toBe("easier");
    expect(nextDial({ rolling: 0.7 })).toBe("steady");
  });

  it("holds steady inside the calibrated band", () => {
    expect(nextDial({ rolling: 0.8 })).toBe("steady");
  });
});

describe("dialDirective", () => {
  it("raises difficulty on harder", () => {
    expect(dialDirective("harder")).toBe(
      "Success rate is high — raise difficulty: bigger steps, fewer hints " +
        "(max 1 before the learner commits), adversarial edge cases.",
    );
  });

  it("shrinks the step on easier", () => {
    expect(dialDirective("easier")).toBe(
      "Success rate is low — shrink the step: smaller task, provide a worked " +
        "partial solution, keep success near 80%.",
    );
  });

  it("holds difficulty on steady", () => {
    expect(dialDirective("steady")).toBe(
      "Challenge is calibrated (~80% success) — hold difficulty steady.",
    );
  });
});

describe("gainFromOutcome", () => {
  it("gives novices the full base gain", () => {
    expect(gainFromOutcome({ success: 1, level: "novice" })).toBe(0.2);
  });

  it("scales gain down by level rank", () => {
    expect(gainFromOutcome({ success: 1, level: "apprentice" })).toBe(0.15);
    expect(gainFromOutcome({ success: 1, level: "practitioner" })).toBe(0.1);
    expect(gainFromOutcome({ success: 1, level: "expert" })).toBe(0.05);
  });

  it("scales by success and rounds to 2 decimals", () => {
    expect(gainFromOutcome({ success: 0.5, level: "apprentice" })).toBe(0.08);
    expect(gainFromOutcome({ success: 0, level: "novice" })).toBe(0);
  });
});

describe("governorLine", () => {
  it("shows the rolling percentage and the dial direction", () => {
    expect(governorLine({ dial: "easier", rolling: 0.62 })).toBe(
      "governor: target 80% · rolling 62% · easing difficulty",
    );
    expect(governorLine({ dial: "harder", rolling: 0.95 })).toBe(
      "governor: target 80% · rolling 95% · raising difficulty",
    );
  });

  it("shows n/a when there is no rolling signal", () => {
    expect(governorLine({ dial: "steady", rolling: null })).toBe(
      "governor: target 80% · rolling n/a · holding difficulty steady",
    );
  });
});
