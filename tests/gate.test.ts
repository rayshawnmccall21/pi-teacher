import { describe, expect, it } from "vitest";
import { PROMOTION_THRESHOLD, newProfile, type LearnerProfile } from "../src/index.js";
import {
  blockReason,
  deriveGatePolicy,
  gateAnnotation,
  gateStatus,
  renderLadder,
  shouldBlockEdit,
  wantsAdvance,
  type GatePolicy,
} from "../src/gate.js";

function profileWith(topics: Record<string, number>): LearnerProfile {
  const profile = newProfile("s1");
  for (const [topic, mastery] of Object.entries(topics)) {
    profile.topics[topic] = { topic, mastery, attempts: 1 };
  }
  return profile;
}

describe("gateStatus", () => {
  it("reports mastery against the promotion threshold", () => {
    const profile = profileWith({ closures: 0.72 });
    const status = gateStatus(profile, "closures");
    expect(status).toEqual({
      topic: "closures",
      mastery: 0.72,
      needed: PROMOTION_THRESHOLD,
      mastered: false,
    });
  });

  it("marks the topic mastered at the threshold", () => {
    const profile = profileWith({ closures: PROMOTION_THRESHOLD });
    expect(gateStatus(profile, "closures").mastered).toBe(true);
  });

  it("treats unknown topics as zero mastery", () => {
    const status = gateStatus(newProfile("s1"), "monads");
    expect(status.mastery).toBe(0);
    expect(status.mastered).toBe(false);
  });

  it("normalises the topic slug", () => {
    const profile = profileWith({ closures: 0.9 });
    expect(gateStatus(profile, "  Closures ").mastered).toBe(true);
  });
});

describe("renderLadder", () => {
  it("renders a 10-segment bar per topic plus a level line", () => {
    const profile = profileWith({ closures: 0.72 });
    profile.level = "apprentice";
    expect(renderLadder(profile)).toEqual([
      "closures  ▓▓▓▓▓▓▓░░░ 72%",
      "level: apprentice (promotion at 80% avg mastery)",
    ]);
  });

  it("pads topic names to the longest name", () => {
    const profile = profileWith({ io: 1, closures: 0 });
    const lines = renderLadder(profile);
    expect(lines[0]).toBe("io        ▓▓▓▓▓▓▓▓▓▓ 100%");
    expect(lines[1]).toBe("closures  ░░░░░░░░░░ 0%");
  });

  it("reports an empty ladder for a fresh profile", () => {
    expect(renderLadder(newProfile("s1"))).toEqual(["level: novice — no topics tracked yet"]);
  });
});

describe("gateAnnotation", () => {
  it("names the topic, its mastery, and the fastest path to clear the gate", () => {
    const status = gateStatus(profileWith({ closures: 0.72 }), "closures");
    expect(gateAnnotation(status)).toBe(
      "[MASTERY GATE] Topic 'closures' is at 72% (needs 80%). Do NOT advance to a new topic; " +
        "offer the fastest path to clear the gate (teacher_quiz retrieval round or /teach-back), " +
        "per the pi-teacher skill.",
    );
  });
});

describe("wantsAdvance", () => {
  it("detects /teach commands", () => {
    expect(wantsAdvance("/teach recursion")).toBe(true);
    expect(wantsAdvance("  /teach-back")).toBe(true);
  });

  it("detects next-topic and move-on phrasing", () => {
    expect(wantsAdvance("Can we do the NEXT TOPIC?")).toBe(true);
    expect(wantsAdvance("let's move on please")).toBe(true);
  });

  it("detects 'teach me ... now'", () => {
    expect(wantsAdvance("teach me monads now")).toBe(true);
  });

  it("ignores ordinary questions", () => {
    expect(wantsAdvance("teach me closures")).toBe(false);
    expect(wantsAdvance("what is a closure?")).toBe(false);
  });
});

describe("deriveGatePolicy", () => {
  it("gives novices a worked-example stance with full agent edits", () => {
    const policy = deriveGatePolicy("novice");
    expect(policy.level).toBe("novice");
    expect(policy.agentEdits).toBe("everything");
    expect(policy.stance).toContain("narrates");
    expect(policy.stance).toContain("self-explanation");
  });

  it("gives apprentices a completion stance outside learner files", () => {
    const policy = deriveGatePolicy("apprentice");
    expect(policy.agentEdits).toBe("outside-learner-files");
    expect(policy.stance).toContain("mark_learner_files");
  });

  it("gives practitioners a review stance restricted to the learning area", () => {
    const policy = deriveGatePolicy("practitioner");
    expect(policy.agentEdits).toBe("learning-area-only");
    expect(policy.stance).toContain("does not write");
  });

  it("gives experts a transfer stance with minimal help", () => {
    const policy = deriveGatePolicy("expert");
    expect(policy.agentEdits).toBe("learning-area-only");
    expect(policy.stance).toContain("counter-question");
    expect(policy.stance).toContain("minimal help");
  });
});

describe("shouldBlockEdit", () => {
  const root = "/proj";
  const block = (policy: GatePolicy, path: string, learnerFiles: string[] = []): boolean =>
    shouldBlockEdit({ policy, path, learnerFiles, root });

  it("never blocks the learning area or the teacher records", () => {
    const policy = deriveGatePolicy("expert");
    expect(block(policy, "/proj/learning/lesson-1.md")).toBe(false);
    expect(block(policy, "/proj/.pi-teacher/records.json")).toBe(false);
    expect(block(policy, "learning/lesson-1.md")).toBe(false);
  });

  it("never blocks anything for the everything scope", () => {
    const policy = deriveGatePolicy("novice");
    expect(block(policy, "/proj/src/app.ts", ["src/app.ts"])).toBe(false);
  });

  it("blocks learner files for the outside-learner-files scope", () => {
    const policy = deriveGatePolicy("apprentice");
    expect(block(policy, "/proj/src/app.ts", ["src/app.ts"])).toBe(true);
    expect(block(policy, "/proj/src/util.ts", ["src/app.ts"])).toBe(false);
  });

  it("treats a learner directory as covering its children", () => {
    const policy = deriveGatePolicy("apprentice");
    expect(block(policy, "/proj/src/kata/step-1.ts", ["src/kata"])).toBe(true);
    expect(block(policy, "/proj/src/kata-notes.md", ["src/kata"])).toBe(false);
  });

  it("normalises root and ./ prefixes on both sides", () => {
    const policy = deriveGatePolicy("apprentice");
    expect(block(policy, "./src/app.ts", ["/proj/src/app.ts"])).toBe(true);
    expect(block(policy, "/proj/src/app.ts", ["./src/app.ts"])).toBe(true);
  });

  it("blocks everything outside the learning area for learning-area-only", () => {
    const policy = deriveGatePolicy("practitioner");
    expect(block(policy, "/proj/src/app.ts")).toBe(true);
    expect(block(policy, "/proj/README.md", ["src/app.ts"])).toBe(true);
  });
});

describe("blockReason", () => {
  it("redirects the model pedagogically", () => {
    const policy = deriveGatePolicy("apprentice");
    expect(blockReason({ policy, path: "src/app.ts" })).toBe(
      "Fading gate (apprentice): src/app.ts is the learner's to write. " +
        "Do not edit it — instead describe the next small step and let the learner type it.",
    );
  });
});
