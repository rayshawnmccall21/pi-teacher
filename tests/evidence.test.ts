import { describe, expect, it } from "vitest";
import {
  addEvidence,
  brierScore,
  calibrationBins,
  calibrationLines,
  confidenceToProbability,
  emptyEvidence,
  evidenceDigest,
  parseEvidence,
  serializeEvidence,
  topicSummaries,
  weakestFirst,
  type EvidenceEntry,
  type TopicEvidence,
} from "../src/evidence.js";

const entry = (overrides: Partial<EvidenceEntry>): EvidenceEntry => ({
  topic: "closures",
  kind: "quiz",
  correct: true,
  at: "2026-07-12T10:00:00Z",
  ...overrides,
});

describe("emptyEvidence", () => {
  it("starts at version 1 with no entries", () => {
    expect(emptyEvidence()).toEqual({ version: 1, entries: [] });
  });
});

describe("parseEvidence", () => {
  it("round-trips a serialized file", () => {
    const file = addEvidence(emptyEvidence(), entry({ confidence: 4, note: "first pass" }));
    expect(parseEvidence(serializeEvidence(file))).toEqual(file);
  });

  it("extracts the first JSON object from surrounding prose", () => {
    const raw = `prefix {"version":1,"entries":[{"topic":"t","kind":"check","correct":false,"at":"2026-01-01T00:00:00Z"}]} suffix`;
    expect(parseEvidence(raw).entries).toHaveLength(1);
  });

  it("returns an empty file for unusable input", () => {
    expect(parseEvidence("not json")).toEqual(emptyEvidence());
    expect(parseEvidence("[1,2]")).toEqual(emptyEvidence());
    expect(parseEvidence('{"version":1}')).toEqual(emptyEvidence());
    expect(parseEvidence('{"version":1,"entries":[')).toEqual(emptyEvidence());
    expect(parseEvidence('{"version":1,"entries":"nope"}')).toEqual(emptyEvidence());
  });

  it("drops malformed entries and keeps valid ones", () => {
    const raw = JSON.stringify({
      version: 1,
      entries: [
        entry({}),
        "not an object",
        { topic: "t", kind: "sorcery", correct: true, at: "2026-01-01" },
        { topic: 5, kind: "quiz", correct: true, at: "2026-01-01" },
        { topic: "t", kind: "quiz", correct: "yes", at: "2026-01-01" },
        { topic: "t", kind: "quiz", correct: true },
        entry({ topic: "t2", kind: "kata", confidence: 3 }),
        { ...entry({}), confidence: "high" },
        { ...entry({}), note: 42 },
      ],
    });
    const file = parseEvidence(raw);
    expect(file.entries).toEqual([entry({}), entry({ topic: "t2", kind: "kata", confidence: 3 })]);
  });
});

describe("serializeEvidence", () => {
  it("emits 2-space-indented JSON ending in a newline", () => {
    const text = serializeEvidence(emptyEvidence());
    expect(text).toBe('{\n  "version": 1,\n  "entries": []\n}\n');
  });
});

describe("addEvidence", () => {
  it("returns a new file with the entry appended", () => {
    const before = emptyEvidence();
    const after = addEvidence(before, entry({}));
    expect(after.entries).toHaveLength(1);
    expect(before.entries).toHaveLength(0);
    expect(after).not.toBe(before);
  });
});

describe("topicSummaries", () => {
  it("aggregates totals, correct counts, rate, and last timestamp per topic", () => {
    const entries = [
      entry({ at: "2026-07-10T00:00:00Z" }),
      entry({ correct: false, at: "2026-07-12T00:00:00Z" }),
      entry({ at: "2026-07-11T00:00:00Z" }),
      entry({ topic: "recursion", kind: "recall", correct: false, at: "2026-07-01T00:00:00Z" }),
    ];
    const summaries = topicSummaries(entries);
    expect(summaries).toEqual([
      {
        topic: "closures",
        total: 3,
        correct: 2,
        rate: 2 / 3,
        lastAt: "2026-07-12T00:00:00Z",
      },
      { topic: "recursion", total: 1, correct: 0, rate: 0, lastAt: "2026-07-01T00:00:00Z" },
    ]);
  });

  it("returns nothing for no entries", () => {
    expect(topicSummaries([])).toEqual([]);
  });
});

describe("weakestFirst", () => {
  const summary = (topic: string, correct: number, total: number): TopicEvidence => ({
    topic,
    total,
    correct,
    rate: correct / total,
    lastAt: "2026-07-12T00:00:00Z",
  });

  it("sorts ascending by rate, ties broken by fewer attempts", () => {
    const sorted = weakestFirst([summary("a", 3, 4), summary("b", 1, 2), summary("c", 2, 4)]);
    expect(sorted.map((s) => s.topic)).toEqual(["b", "c", "a"]);
  });

  it("does not mutate its input", () => {
    const input = [summary("a", 1, 1), summary("b", 0, 1)];
    weakestFirst(input);
    expect(input.map((s) => s.topic)).toEqual(["a", "b"]);
  });
});

describe("evidenceDigest", () => {
  it("returns a header plus per-topic lines, weakest first", () => {
    const entries = [
      entry({}),
      entry({ correct: false }),
      entry({ topic: "recursion", correct: true, at: "2026-07-11T09:30:00Z" }),
    ];
    const digest = evidenceDigest({ entries });
    expect(digest[0]).toBe("Evidence ledger (.pi-teacher/evidence.json):");
    expect(digest[1]).toBe("closures: 1/2 correct, last 2026-07-12");
    expect(digest[2]).toBe("recursion: 1/1 correct, last 2026-07-11");
  });

  it("caps total lines at maxLines", () => {
    const entries = ["a", "b", "c", "d"].map((topic) => entry({ topic }));
    expect(evidenceDigest({ entries, maxLines: 3 })).toHaveLength(3);
  });

  it("returns an empty digest for no entries", () => {
    expect(evidenceDigest({ entries: [] })).toEqual([]);
  });
});

describe("confidenceToProbability", () => {
  it("maps the 1..5 scale to 0.2..1.0", () => {
    expect(confidenceToProbability(1)).toBeCloseTo(0.2);
    expect(confidenceToProbability(3)).toBeCloseTo(0.6);
    expect(confidenceToProbability(5)).toBe(1);
  });

  it("clamps out-of-range confidence", () => {
    expect(confidenceToProbability(0)).toBeCloseTo(0.2);
    expect(confidenceToProbability(9)).toBe(1);
  });
});

describe("brierScore", () => {
  it("returns null when no entry carries confidence", () => {
    expect(brierScore([entry({}), entry({ correct: false })])).toBeNull();
  });

  it("averages squared probability error over confident entries", () => {
    const entries = [
      entry({ confidence: 5, correct: true }),
      entry({ confidence: 5, correct: false }),
      entry({}),
    ];
    // (1 - 1)^2 = 0 and (1 - 0)^2 = 1, mean 0.5; the unconfident entry is ignored.
    expect(brierScore(entries)).toBeCloseTo(0.5);
  });

  it("scores a perfectly calibrated hedge", () => {
    expect(brierScore([entry({ confidence: 3, correct: true })])).toBeCloseTo(0.16);
  });
});

describe("calibrationBins", () => {
  it("builds one bin per stated confidence, ascending", () => {
    const entries = [
      entry({ confidence: 5, correct: true }),
      entry({ confidence: 5, correct: false }),
      entry({ confidence: 2, correct: true }),
      entry({}),
    ];
    expect(calibrationBins(entries)).toEqual([
      { confidence: 2, total: 1, hitRate: 1 },
      { confidence: 5, total: 2, hitRate: 0.5 },
    ]);
  });

  it("returns no bins without confidence data", () => {
    expect(calibrationBins([entry({})])).toEqual([]);
  });
});

describe("calibrationLines", () => {
  it("flags overconfidence with a down marker", () => {
    const lines = calibrationLines([{ confidence: 5, total: 7, hitRate: 5 / 7 }]);
    expect(lines).toEqual(["confidence 5: 71% correct over 7 — overconfident ▼"]);
  });

  it("flags underconfidence with an up marker", () => {
    const lines = calibrationLines([{ confidence: 2, total: 4, hitRate: 0.75 }]);
    expect(lines[0]).toContain("underconfident ▲");
  });

  it("marks hit rates within 10 points as calibrated", () => {
    const lines = calibrationLines([{ confidence: 4, total: 10, hitRate: 0.9 }]);
    expect(lines[0]).toContain("✓");
    expect(lines[0]).not.toContain("▲");
    expect(lines[0]).not.toContain("▼");
  });
});
