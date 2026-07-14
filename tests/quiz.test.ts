import { describe, expect, it } from "vitest";
import {
  RECALL_PASS_THRESHOLD,
  buildGraderPrompt,
  dueQuizTopics,
  gainFromQuiz,
  gradeMcq,
  interleaveQueue,
  parseRecallGrade,
  quizScore,
  recallResult,
  summariseQuiz,
  type ItemResult,
  type QuizItem,
} from "../src/quiz.js";
import type { LearnerProfile } from "../src/index.js";

const mcqItem: QuizItem = {
  id: "q1",
  type: "mcq",
  question: "What does a closure capture?",
  options: [
    { label: "Variable bindings", whyWrong: "" },
    {
      label: "Variable values",
      whyWrong: "Values are read at call time, not copied at definition time.",
    },
    { label: "The call stack" },
  ],
  correctIndex: 0,
  processHint: "Closures capture bindings, so later mutations are visible through the closure.",
};

const recallItem: QuizItem = {
  id: "q2",
  type: "recall",
  question: "Explain how event delegation works.",
  expectedPoints: ["events bubble up", "one listener on an ancestor", "match event.target"],
  processHint: "Delegation works because bubbling routes descendant events through the ancestor.",
};

describe("gradeMcq", () => {
  it("marks the correct choice and feeds back the process hint", () => {
    const result = gradeMcq(mcqItem, 0);
    expect(result).toEqual({ itemId: "q1", correct: true, feedback: mcqItem.processHint });
  });

  it("feeds back the chosen distractor's whyWrong on a wrong choice", () => {
    const result = gradeMcq(mcqItem, 1);
    expect(result.correct).toBe(false);
    expect(result.feedback).toBe("Values are read at call time, not copied at definition time.");
  });

  it("falls back to the process hint when the distractor has no whyWrong", () => {
    const result = gradeMcq(mcqItem, 2);
    expect(result.correct).toBe(false);
    expect(result.feedback).toBe(mcqItem.processHint);
  });

  it("falls back to the process hint when whyWrong is empty", () => {
    const emptyWhyWrong = gradeMcq({ ...mcqItem, correctIndex: 1 }, 0);
    expect(emptyWhyWrong.correct).toBe(false);
    expect(emptyWhyWrong.feedback).toBe(mcqItem.processHint);
  });

  it("treats an out-of-range index as incorrect with the process hint", () => {
    const result = gradeMcq(mcqItem, 9);
    expect(result).toEqual({ itemId: "q1", correct: false, feedback: mcqItem.processHint });
  });

  it("treats a negative index as incorrect", () => {
    expect(gradeMcq(mcqItem, -1).correct).toBe(false);
  });

  it("treats a missing options array as incorrect", () => {
    const item: QuizItem = { ...recallItem, correctIndex: 0 };
    expect(gradeMcq(item, 0)).toEqual({
      itemId: "q2",
      correct: false,
      feedback: recallItem.processHint,
    });
  });

  it("treats a missing correctIndex as incorrect", () => {
    const item: QuizItem = {
      id: "q3",
      type: "mcq",
      question: "?",
      options: [{ label: "A" }],
      processHint: "hint",
    };
    expect(gradeMcq(item, 0).correct).toBe(false);
  });
});

describe("parseRecallGrade", () => {
  it("parses a bare JSON object", () => {
    const grade = parseRecallGrade('{"score":0.5,"missingPoints":["a"],"feedback":"f"}');
    expect(grade).toEqual({ score: 0.5, missingPoints: ["a"], feedback: "f" });
  });

  it("extracts the first JSON object from prose and code fences", () => {
    const raw =
      'Here is my grade:\n```json\n{"score":1,"missingPoints":[],"feedback":"all points covered"}\n```\nDone.';
    const grade = parseRecallGrade(raw);
    expect(grade?.score).toBe(1);
    expect(grade?.missingPoints).toEqual([]);
  });

  it("survives braces inside string values", () => {
    const raw =
      'x {"score":0.4,"missingPoints":[],"feedback":"use {} literals, not new Object()"} y';
    expect(parseRecallGrade(raw)?.feedback).toBe("use {} literals, not new Object()");
  });

  it("clamps score above 1 and below 0", () => {
    expect(parseRecallGrade('{"score":3,"missingPoints":[],"feedback":"f"}')?.score).toBe(1);
    expect(parseRecallGrade('{"score":-2,"missingPoints":[],"feedback":"f"}')?.score).toBe(0);
  });

  it("returns null when there is no JSON object", () => {
    expect(parseRecallGrade("no json here")).toBeNull();
    expect(parseRecallGrade("[1,2,3]")).toBeNull();
  });

  it("returns null for a truncated object", () => {
    expect(parseRecallGrade('{"score":0.5,"missingPoints":[')).toBeNull();
  });

  it("returns null when score is not a number", () => {
    expect(parseRecallGrade('{"score":"high","missingPoints":[],"feedback":"f"}')).toBeNull();
  });

  it("returns null when missingPoints is not a string array", () => {
    expect(parseRecallGrade('{"score":1,"missingPoints":"a","feedback":"f"}')).toBeNull();
    expect(parseRecallGrade('{"score":1,"missingPoints":[1],"feedback":"f"}')).toBeNull();
  });

  it("returns null when feedback is not a string", () => {
    expect(parseRecallGrade('{"score":1,"missingPoints":[],"feedback":2}')).toBeNull();
  });
});

describe("recallResult", () => {
  it("passes at or above the threshold", () => {
    const grade = {
      score: RECALL_PASS_THRESHOLD,
      missingPoints: [],
      feedback: "covered the mechanism",
    };
    const result = recallResult({ item: recallItem, grade });
    expect(result).toEqual({ itemId: "q2", correct: true, feedback: "covered the mechanism" });
  });

  it("fails below the threshold", () => {
    const grade = { score: 0.5, missingPoints: ["events bubble up"], feedback: "missed bubbling" };
    expect(recallResult({ item: recallItem, grade }).correct).toBe(false);
  });

  it("falls back to the process hint when grader feedback is empty", () => {
    const grade = { score: 0.9, missingPoints: [], feedback: "" };
    expect(recallResult({ item: recallItem, grade }).feedback).toBe(recallItem.processHint);
  });
});

describe("quizScore", () => {
  const result = (correct: boolean): ItemResult => ({ itemId: "x", correct, feedback: "f" });

  it("returns the fraction correct", () => {
    expect(quizScore([result(true), result(false), result(true), result(true)])).toBeCloseTo(0.75);
  });

  it("returns 0 for no results", () => {
    expect(quizScore([])).toBe(0);
  });
});

describe("gainFromQuiz", () => {
  it("scales the score fraction by the quiz gain cap", () => {
    expect(gainFromQuiz(1)).toBeCloseTo(0.2);
    expect(gainFromQuiz(0.5)).toBeCloseTo(0.1);
  });

  it("clamps out-of-range fractions", () => {
    expect(gainFromQuiz(2)).toBeCloseTo(0.2);
    expect(gainFromQuiz(-1)).toBe(0);
  });
});

describe("summariseQuiz", () => {
  const pass: ItemResult = { itemId: "q1", correct: true, feedback: "bindings, not values" };
  const fail: ItemResult = { itemId: "q2", correct: false, feedback: "missed bubbling" };

  it("lists each item with a mark and feedback plus the score", () => {
    const report = summariseQuiz({ topic: "closures", results: [pass, fail] });
    expect(report).toContain("closures");
    expect(report).toContain("✓ q1: bindings, not values");
    expect(report).toContain("✗ q2: missed bubbling");
    expect(report).toContain("50%");
  });

  it("suggests a learning record at 80% or above", () => {
    const report = summariseQuiz({ topic: "closures", results: [pass, pass, pass, pass, fail] });
    expect(report).toContain("80%");
    expect(report).toContain("learning/learning-records/");
    expect(report).toContain("skills/pi-teacher/LEARNING-RECORD-FORMAT.md");
  });

  it("names the weakest items below 80%", () => {
    const report = summariseQuiz({ topic: "closures", results: [pass, fail] });
    expect(report).toContain("reteach");
    expect(report).toContain("q2");
    expect(report).not.toContain("learning/learning-records/");
  });

  it("asks for another run when there are no results", () => {
    const report = summariseQuiz({ topic: "closures", results: [] });
    expect(report).toContain("0%");
    expect(report).toContain("again");
  });
});

describe("buildGraderPrompt", () => {
  it("grades only against the expected points and demands strict JSON", () => {
    const prompt = buildGraderPrompt(recallItem);
    expect(prompt).toContain("ONLY");
    expect(prompt).toContain("- events bubble up");
    expect(prompt).toContain("- match event.target");
    expect(prompt).toContain('{"score"');
    expect(prompt).toContain("missingPoints");
    expect(prompt).toContain("no praise");
    expect(prompt).toContain(recallItem.question);
  });

  it("tolerates items without expected points", () => {
    const prompt = buildGraderPrompt(mcqItem);
    expect(prompt).toContain(mcqItem.question);
  });
});

describe("interleaveQueue", () => {
  it("is deterministic for the same seed", () => {
    const topics = ["a", "b", "c", "d", "e"];
    const first = interleaveQueue({ topics, seed: 42 });
    const second = interleaveQueue({ topics, seed: 42 });
    expect(first).toEqual(second);
  });

  it("preserves the multiset of topics", () => {
    const topics = ["a", "a", "b", "c", "c", "c"];
    const queue = interleaveQueue({ topics, seed: 7 });
    expect([...queue].sort()).toEqual([...topics].sort());
  });

  it("varies order across seeds", () => {
    const topics = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const orders = new Set(
      [1, 2, 3, 4, 5].map((seed) => interleaveQueue({ topics, seed }).join(",")),
    );
    expect(orders.size).toBeGreaterThan(1);
  });

  it("avoids adjacent duplicates when avoidable", () => {
    for (let seed = 0; seed < 20; seed += 1) {
      const queue = interleaveQueue({ topics: ["a", "a", "a", "b", "b", "c"], seed });
      for (let i = 1; i < queue.length; i += 1) {
        expect(queue[i]).not.toBe(queue[i - 1]);
      }
    }
  });

  it("still returns everything when duplicates are unavoidable", () => {
    const queue = interleaveQueue({ topics: ["a", "a", "a", "b"], seed: 3 });
    expect([...queue].sort()).toEqual(["a", "a", "a", "b"]);
  });

  it("handles empty and single-topic queues", () => {
    expect(interleaveQueue({ topics: [], seed: 1 })).toEqual([]);
    expect(interleaveQueue({ topics: ["solo"], seed: 1 })).toEqual(["solo"]);
  });

  it("normalises negative and fractional seeds", () => {
    const topics = ["a", "b", "c"];
    expect(interleaveQueue({ topics, seed: -4.7 })).toEqual(
      interleaveQueue({ topics, seed: -4.7 }),
    );
  });
});

describe("dueQuizTopics", () => {
  const profile: LearnerProfile = {
    id: "s1",
    level: "apprentice",
    topics: {
      closures: { topic: "closures", mastery: 0.9, attempts: 4 },
      recursion: { topic: "recursion", mastery: 0.3, attempts: 2 },
      "big-o": { topic: "big-o", mastery: 0.6, attempts: 3 },
    },
  };

  it("returns topics below the default ceiling, weakest first", () => {
    expect(dueQuizTopics({ profile })).toEqual(["recursion", "big-o"]);
  });

  it("honours a custom ceiling", () => {
    expect(dueQuizTopics({ profile, maxMastery: 0.5 })).toEqual(["recursion"]);
  });

  it("returns nothing for an empty profile", () => {
    expect(dueQuizTopics({ profile: { id: "s2", level: "novice", topics: {} } })).toEqual([]);
  });
});
