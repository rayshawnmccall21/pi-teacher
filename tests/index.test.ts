import { describe, expect, it } from "vitest";
import {
  PROMOTION_THRESHOLD,
  LEVEL_ORDER,
  clamp,
  parseLevel,
  levelRank,
  newProfile,
  recordProgress,
  maybePromote,
  buildExplanation,
  summarise,
  type LearnerProfile,
} from "../src/index.js";

describe("clamp", () => {
  it("clamps above the max", () => {
    expect(clamp(1.2, 0, 1)).toBe(1);
  });

  it("clamps below the min", () => {
    expect(clamp(-3, 0, 1)).toBe(0);
  });

  it("passes through in-range values", () => {
    expect(clamp(0.5, 0, 1)).toBe(0.5);
  });
});

describe("parseLevel", () => {
  it("parses known levels case-insensitively", () => {
    expect(parseLevel("Expert")).toBe("expert");
    expect(parseLevel("  practitioner ")).toBe("practitioner");
  });

  it("defaults unknown input to novice", () => {
    expect(parseLevel("wizard")).toBe("novice");
    expect(parseLevel("")).toBe("novice");
  });
});

describe("levelRank", () => {
  it("ranks novice at 0 and expert at the top", () => {
    expect(levelRank("novice")).toBe(0);
    expect(levelRank("expert")).toBe(LEVEL_ORDER.length - 1);
  });
});

describe("newProfile", () => {
  it("starts novice with no topics", () => {
    const profile = newProfile("s1");
    expect(profile.level).toBe("novice");
    expect(profile.topics).toEqual({});
    expect(profile.id).toBe("s1");
  });
});

describe("recordProgress", () => {
  it("seeds an unknown topic at the given gain", () => {
    const profile = newProfile("s1");
    const state = recordProgress(profile, "recursion", 0.2);
    expect(state.mastery).toBeCloseTo(0.2);
    expect(state.attempts).toBe(1);
    expect(profile.topics["recursion"]).toBe(state);
  });

  it("accumulates gain and attempts on repeat topics", () => {
    const profile = newProfile("s1");
    recordProgress(profile, "loops", 0.3);
    const state = recordProgress(profile, "loops", 0.25);
    expect(state.mastery).toBeCloseTo(0.55);
    expect(state.attempts).toBe(2);
  });

  it("slugs the topic name", () => {
    const profile = newProfile("s1");
    recordProgress(profile, "  Big-O Notation ", 0.1);
    expect(profile.topics["big-o notation"]).toBeDefined();
  });

  it("clamps mastery at 1", () => {
    const profile = newProfile("s1");
    const state = recordProgress(profile, "arrays", 2);
    expect(state.mastery).toBe(1);
  });
});

describe("maybePromote", () => {
  it("does not promote below the threshold", () => {
    const profile = newProfile("s1");
    recordProgress(profile, "a", 0.5);
    expect(maybePromote(profile)).toBe("novice");
  });

  it("promotes when average mastery clears the threshold", () => {
    const profile = newProfile("s1");
    recordProgress(profile, "a", PROMOTION_THRESHOLD + 0.05);
    recordProgress(profile, "b", PROMOTION_THRESHOLD + 0.1);
    expect(maybePromote(profile)).toBe("apprentice");
  });

  it("caps at expert", () => {
    const profile: LearnerProfile = {
      id: "s1",
      level: "expert",
      topics: { a: { topic: "a", mastery: 1, attempts: 5 } },
    };
    expect(maybePromote(profile)).toBe("expert");
  });

  it("does nothing with no topics", () => {
    const profile = newProfile("s1");
    expect(maybePromote(profile)).toBe("novice");
  });
});

describe("buildExplanation", () => {
  it("anchors lower levels on analogy and the pi-teacher workspace", () => {
    const brief = buildExplanation("closures", "novice");
    expect(brief).toContain("Concept: closures");
    expect(brief).toContain("MISSION.md");
    expect(brief).toContain("analogy");
  });

  it("anchors higher levels on edge cases and trade-offs", () => {
    const brief = buildExplanation("monads", "expert");
    expect(brief).toContain("edge cases");
    expect(brief).toContain("where intuition breaks");
  });
});

describe("summarise", () => {
  it("lists each topic with mastery percentage", () => {
    const profile = newProfile("s1");
    recordProgress(profile, "recursion", 0.6);
    const summary = summarise(profile);
    expect(summary).toContain("level: novice");
    expect(summary).toContain("recursion: 60%");
    expect(summary).toContain("topics: 1");
  });
});
