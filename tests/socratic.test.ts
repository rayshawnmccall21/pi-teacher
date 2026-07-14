import { describe, expect, it } from "vitest";
import {
  socraticContract,
  countQuestions,
  precheckTurn,
  parseInterrogative,
  elaborationPrompt,
  checkReturnText,
  predictionText,
  type Interrogative,
} from "../src/socratic.js";

describe("socraticContract", () => {
  it("states the one-question discipline and the insight capture", () => {
    const contract = socraticContract({});
    expect(contract).toContain("ONE");
    expect(contract).toContain("Do not answer it");
    expect(contract).toContain("capture_insight");
    expect(contract).toContain("assumption");
  });

  it("quotes the learner's last answer verbatim", () => {
    const contract = socraticContract({ lastAnswer: "closures capture variables" });
    expect(contract).toContain('"closures capture variables"');
  });

  it("does not quote when no last answer exists", () => {
    const contract = socraticContract({});
    expect(contract).not.toContain('""');
  });

  it("prepends the violation note as a correction", () => {
    const contract = socraticContract({ violationNote: "You asked 3 questions." });
    expect(contract.startsWith("Correction")).toBe(true);
    expect(contract).toContain("You asked 3 questions.");
  });
});

describe("countQuestions", () => {
  it("counts question marks in plain text", () => {
    expect(countQuestions("What? Why? How?")).toBe(3);
    expect(countQuestions("No questions here.")).toBe(0);
  });

  it("ignores question marks inside code fences", () => {
    expect(countQuestions("What?\n```\nx ? a : b;\ny ? c : d;\n```\nWhy?")).toBe(2);
  });

  it("treats an unclosed fence as code to the end", () => {
    expect(countQuestions("What?\n```\nx ? a : b;")).toBe(1);
  });

  it("handles empty text", () => {
    expect(countQuestions("")).toBe(0);
  });
});

describe("precheckTurn", () => {
  it("passes a turn with exactly one question", () => {
    expect(precheckTurn("What happens at the base case?")).toEqual({ ok: true });
  });

  it("passes a turn with two questions", () => {
    expect(precheckTurn("Is it A? Or B?").ok).toBe(true);
  });

  it("fails a turn with no question", () => {
    const result = precheckTurn("Recursion is when a function calls itself.");
    expect(result.ok).toBe(false);
    expect(result.note).toContain("no question");
    expect(result.note).toContain("exactly one");
  });

  it("fails a turn with more than two questions", () => {
    const result = precheckTurn("A? B? C?");
    expect(result.ok).toBe(false);
    expect(result.note).toContain("3 questions");
    expect(result.note).toContain("exactly one");
  });

  it("fails an overlong turn as a lecture", () => {
    const result = precheckTurn(`${"a".repeat(1300)}?`);
    expect(result.ok).toBe(false);
    expect(result.note).toContain("lecture");
  });

  it("allows a turn at exactly the length limit", () => {
    expect(precheckTurn(`${"a".repeat(1199)}?`).ok).toBe(true);
  });

  it("does not count fenced question marks toward the limit", () => {
    expect(precheckTurn("Why?\n```\na ? b : c;\nd ? e : f;\n```").ok).toBe(true);
  });
});

describe("parseInterrogative", () => {
  it("parses ?why with a topic", () => {
    expect(parseInterrogative("?why closures")).toEqual({ kind: "why", topic: "closures" });
  });

  it("parses ?how and ?what-if case-insensitively", () => {
    expect(parseInterrogative("?HOW does GC work")).toEqual({
      kind: "how",
      topic: "does GC work",
    });
    expect(parseInterrogative("?What-If the cache dies")).toEqual({
      kind: "what-if",
      topic: "the cache dies",
    });
  });

  it("allows an empty topic", () => {
    expect(parseInterrogative("?why")).toEqual({ kind: "why", topic: "" });
    expect(parseInterrogative("  ?how  ")).toEqual({ kind: "how", topic: "" });
  });

  it("rejects non-interrogative input", () => {
    expect(parseInterrogative("why closures")).toBeNull();
    expect(parseInterrogative("?when closures")).toBeNull();
    expect(parseInterrogative("?whyever")).toBeNull();
    expect(parseInterrogative("")).toBeNull();
  });
});

describe("elaborationPrompt", () => {
  const interrogative: Interrogative = { kind: "why", topic: "closures" };

  it("carries the kind, topic, and quoted attempt", () => {
    const prompt = elaborationPrompt({ interrogative, attempt: "they capture scope" });
    expect(prompt).toContain("why");
    expect(prompt).toContain("closures");
    expect(prompt).toContain('"they capture scope"');
    expect(prompt).toContain("confirm what is right");
    expect(prompt).toContain("correct what is wrong");
    expect(prompt).toContain("fill only the gap");
    expect(prompt).toContain("follow-up probe");
    expect(prompt).toContain("pi-teacher");
  });

  it("falls back to the last action when the topic is empty", () => {
    const prompt = elaborationPrompt({
      interrogative: { kind: "how", topic: "" },
      attempt: "a guess",
    });
    expect(prompt).toContain("what you just did/said");
  });

  it("marks a declined guess and asks for a narrowing question", () => {
    const prompt = elaborationPrompt({ interrogative, attempt: "   " });
    expect(prompt).toContain("declined to guess");
    expect(prompt).toContain("narrowing Socratic question");
  });
});

describe("checkReturnText", () => {
  it("anchors the explanation to a captured attempt", () => {
    const text = checkReturnText({ concept: "borrow checker", attempt: "it prevents races" });
    expect(text).toBe(
      "Learner's attempt at 'borrow checker' (captured before your explanation): " +
        '"it prevents races". Anchor your explanation to this attempt: confirm what is right, ' +
        "correct what is wrong, fill only the gap.",
    );
  });

  it("treats a pass as novice-on-this-concept", () => {
    const text = checkReturnText({ concept: "borrow checker" });
    expect(text).toBe(
      "Learner passed on 'borrow checker' — treat them as novice on it and teach from first principles.",
    );
  });

  it("treats a blank attempt as a pass", () => {
    expect(checkReturnText({ concept: "monads", attempt: "  " })).toContain("passed on 'monads'");
  });
});

describe("predictionText", () => {
  it("wraps the prediction comparison in a prediction-check block", () => {
    const text = predictionText({ command: "npm test", prediction: "3 tests fail" });
    expect(text).toBe(
      "<prediction-check> Before running `npm test` the learner predicted: " +
        '"3 tests fail". Open your next reply by comparing the prediction with the actual ' +
        "outcome; if it was wrong, ask the learner to explain the discrepancy before " +
        "continuing. </prediction-check>",
    );
  });
});
