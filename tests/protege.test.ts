import { describe, expect, it } from "vitest";
import {
  PROTEGE_MAX_TURNS,
  CAUGHT_BONUS,
  ENDORSED_CAP,
  buildStudentPrompt,
  buildMisconceptionPrompt,
  parseMisconception,
  buildGraderPrompt,
  parseGrade,
  gradeToGain,
  shouldInjectMisconception,
  protegeSummary,
  type ProtegeGrade,
  type ProtegeTurn,
} from "../src/protege.js";

function grade(overrides: Partial<ProtegeGrade> = {}): ProtegeGrade {
  return {
    score: 1,
    gaps: [],
    bestMoment: "",
    misconceptionCaught: false,
    misconceptionEndorsed: false,
    ...overrides,
  };
}

describe("PROTEGE_MAX_TURNS", () => {
  it("caps the session at six turns", () => {
    expect(PROTEGE_MAX_TURNS).toBe(6);
  });
});

describe("buildStudentPrompt", () => {
  it("frames Pip as a curious novice on the topic", () => {
    const prompt = buildStudentPrompt({ topic: "recursion" });
    expect(prompt).toContain("Pip");
    expect(prompt).toContain("recursion");
    expect(prompt).toContain("ONE");
    expect(prompt).toContain("concrete example");
    expect(prompt).toContain("3 sentences");
    expect(prompt).toContain("Never lecture");
  });

  it("omits misconception instructions when no claim is injected", () => {
    const prompt = buildStudentPrompt({ topic: "recursion" });
    expect(prompt).not.toContain("Do not reveal it is wrong");
  });

  it("appends the injected claim verbatim with the reveal ban", () => {
    const prompt = buildStudentPrompt({
      topic: "rust ownership",
      injectClaim: "Rust frees memory with a garbage collector",
    });
    expect(prompt).toContain("'Rust frees memory with a garbage collector'");
    expect(prompt).toContain("ask if you got it right");
    expect(prompt).toContain("Do not reveal it is wrong.");
  });
});

describe("buildMisconceptionPrompt", () => {
  it("asks for one plausible wrong claim plus correction as strict JSON", () => {
    const prompt = buildMisconceptionPrompt("closures");
    expect(prompt).toContain("closures");
    expect(prompt).toContain("ONE");
    expect(prompt).toContain('"claim"');
    expect(prompt).toContain('"correction"');
    expect(prompt).toContain("JSON");
  });
});

describe("parseMisconception", () => {
  it("parses a clean JSON object", () => {
    const raw = '{"claim":"a","correction":"b"}';
    expect(parseMisconception(raw)).toEqual({ claim: "a", correction: "b" });
  });

  it("tolerates prose around the JSON object", () => {
    const raw = 'Sure! Here you go: {"claim":"x","correction":"y"} Hope that helps.';
    expect(parseMisconception(raw)).toEqual({ claim: "x", correction: "y" });
  });

  it("returns null when there is no JSON object", () => {
    expect(parseMisconception("no json here")).toBeNull();
  });

  it("returns null for malformed JSON", () => {
    expect(parseMisconception('{"claim": broken}')).toBeNull();
  });

  it("returns null when fields are missing or not strings", () => {
    expect(parseMisconception('{"claim":"only claim"}')).toBeNull();
    expect(parseMisconception('{"claim":1,"correction":"b"}')).toBeNull();
  });

  it("returns null for a non-object JSON payload", () => {
    expect(parseMisconception("[1,2,3] {")).toBeNull();
    expect(parseMisconception("[1,2,3]")).toBeNull();
    expect(parseMisconception("null")).toBeNull();
    expect(parseMisconception("42")).toBeNull();
  });
});

describe("buildGraderPrompt", () => {
  const transcript: ProtegeTurn[] = [
    { speaker: "learner", text: "Recursion is a function calling itself." },
    { speaker: "student", text: "So it never stops?" },
  ];

  it("includes the rubric weights and the JSON output contract", () => {
    const prompt = buildGraderPrompt({ topic: "recursion", transcript });
    expect(prompt).toContain("recursion");
    expect(prompt).toContain("40%");
    expect(prompt).toContain("25%");
    expect(prompt).toContain("20%");
    expect(prompt).toContain("15%");
    expect(prompt).toContain('"score"');
    expect(prompt).toContain('"misconceptionCaught"');
    expect(prompt).toContain('"misconceptionEndorsed"');
    expect(prompt).toContain("No praise");
  });

  it("formats the transcript as LEARNER/STUDENT lines", () => {
    const prompt = buildGraderPrompt({ topic: "recursion", transcript });
    expect(prompt).toContain("LEARNER: Recursion is a function calling itself.");
    expect(prompt).toContain("STUDENT: So it never stops?");
  });
});

describe("parseGrade", () => {
  it("parses a full grade object", () => {
    const raw =
      '{"score":0.7,"gaps":["no example"],"bestMoment":"base case","misconceptionCaught":true,"misconceptionEndorsed":false}';
    expect(parseGrade(raw)).toEqual({
      score: 0.7,
      gaps: ["no example"],
      bestMoment: "base case",
      misconceptionCaught: true,
      misconceptionEndorsed: false,
    });
  });

  it("clamps the score into [0,1]", () => {
    expect(parseGrade('{"score":1.4}')?.score).toBe(1);
    expect(parseGrade('{"score":-2}')?.score).toBe(0);
  });

  it("defaults missing gaps, bestMoment, and booleans", () => {
    const parsed = parseGrade('{"score":0.5}');
    expect(parsed).toEqual({
      score: 0.5,
      gaps: [],
      bestMoment: "",
      misconceptionCaught: false,
      misconceptionEndorsed: false,
    });
  });

  it("drops non-string entries from gaps", () => {
    const parsed = parseGrade('{"score":0.5,"gaps":["real",42,null]}');
    expect(parsed?.gaps).toEqual(["real"]);
  });

  it("returns null without a numeric score", () => {
    expect(parseGrade('{"gaps":[]}')).toBeNull();
    expect(parseGrade('{"score":"high"}')).toBeNull();
    expect(parseGrade("garbage")).toBeNull();
  });
});

describe("gradeToGain", () => {
  it("scales a clean grade by the teach-back base", () => {
    expect(gradeToGain(grade({ score: 1 }))).toBe(0.25);
    expect(gradeToGain(grade({ score: 0.4 }))).toBe(0.1);
  });

  it("adds the caught bonus", () => {
    expect(CAUGHT_BONUS).toBe(0.1);
    expect(gradeToGain(grade({ score: 1, misconceptionCaught: true }))).toBe(0.28);
    expect(gradeToGain(grade({ score: 0.9, misconceptionCaught: true }))).toBe(0.25);
  });

  it("caps the gain when the learner endorsed the misconception", () => {
    expect(ENDORSED_CAP).toBe(0.5);
    expect(gradeToGain(grade({ score: 1, misconceptionEndorsed: true }))).toBe(0.13);
    expect(gradeToGain(grade({ score: 0.2, misconceptionEndorsed: true }))).toBe(0.05);
  });

  it("applies the endorsed cap after the caught bonus", () => {
    const both = grade({ score: 1, misconceptionCaught: true, misconceptionEndorsed: true });
    expect(gradeToGain(both)).toBe(0.13);
  });
});

describe("shouldInjectMisconception", () => {
  it("never injects for novices", () => {
    expect(shouldInjectMisconception({ turnIndex: 2, level: "novice" })).toBe(false);
    expect(shouldInjectMisconception({ turnIndex: 3, level: "novice" })).toBe(false);
  });

  it("injects on learner turn 3 for apprentices", () => {
    expect(shouldInjectMisconception({ turnIndex: 3, level: "apprentice" })).toBe(true);
    expect(shouldInjectMisconception({ turnIndex: 2, level: "apprentice" })).toBe(false);
  });

  it("injects on learner turn 2 for practitioners and experts", () => {
    expect(shouldInjectMisconception({ turnIndex: 2, level: "practitioner" })).toBe(true);
    expect(shouldInjectMisconception({ turnIndex: 3, level: "practitioner" })).toBe(false);
    expect(shouldInjectMisconception({ turnIndex: 2, level: "expert" })).toBe(true);
    expect(shouldInjectMisconception({ turnIndex: 0, level: "expert" })).toBe(false);
  });
});

describe("protegeSummary", () => {
  it("reports score, top gap, and misconception outcome", () => {
    const summary = protegeSummary({
      topic: "recursion",
      grade: grade({ score: 0.6, gaps: ["never gave an example", "minor"] }),
    });
    expect(summary).toContain("recursion");
    expect(summary).toContain("60%");
    expect(summary).toContain("never gave an example");
    expect(summary).not.toContain("learning/learning-records/");
  });

  it("notes a caught misconception", () => {
    const summary = protegeSummary({
      topic: "recursion",
      grade: grade({ score: 0.6, misconceptionCaught: true }),
    });
    expect(summary).toContain("caught");
  });

  it("notes an endorsed misconception", () => {
    const summary = protegeSummary({
      topic: "recursion",
      grade: grade({ score: 0.4, misconceptionEndorsed: true }),
    });
    expect(summary).toContain("endorsed");
  });

  it("handles an empty gap list", () => {
    const summary = protegeSummary({ topic: "recursion", grade: grade({ score: 0.6 }) });
    expect(summary).toContain("none");
  });

  it("instructs a learning record on a strong score, after confirmation", () => {
    const summary = protegeSummary({ topic: "recursion", grade: grade({ score: 0.85 }) });
    expect(summary).toContain("85%");
    expect(summary).toContain("learning/learning-records/");
    expect(summary).toContain("learner's own words");
    expect(summary).toContain("Evidence");
    expect(summary).toContain("confirm");
  });
});
