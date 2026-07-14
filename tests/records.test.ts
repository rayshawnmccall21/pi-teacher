import { describe, expect, it } from "vitest";
import {
  slugify,
  nextArtifactName,
  renderRecord,
  validateRecord,
  type LearningRecordInput,
} from "../src/records.js";

describe("slugify", () => {
  it("lowercases and dashes non-alphanumerics", () => {
    expect(slugify("Hello, World!")).toBe("hello-world");
  });

  it("collapses runs of separators into single dashes", () => {
    expect(slugify("big  --  O   notation")).toBe("big-o-notation");
  });

  it("trims leading and trailing dashes", () => {
    expect(slugify("  ...closures...  ")).toBe("closures");
  });

  it("caps the slug at 60 characters", () => {
    const slug = slugify("x".repeat(80));
    expect(slug).toHaveLength(60);
  });

  it("does not end with a dash after capping", () => {
    const slug = slugify(`${"a".repeat(59)} ${"b".repeat(20)}`);
    expect(slug).toBe("a".repeat(59));
  });

  it("returns an empty slug for symbol-only input", () => {
    expect(slugify("!!!")).toBe("");
  });
});

describe("nextArtifactName", () => {
  it("starts at 0001 when nothing exists", () => {
    expect(nextArtifactName({ existing: [], slug: "intro", extension: "md" })).toBe(
      "0001-intro.md",
    );
  });

  it("increments past the highest existing number", () => {
    const existing = ["0001-a.md", "0003-b.md", "0002-c.md"];
    expect(nextArtifactName({ existing, slug: "next", extension: "md" })).toBe("0004-next.md");
  });

  it("ignores filenames without a zero-padded prefix", () => {
    const existing = ["README.md", "notes.txt", "12-short.md"];
    expect(nextArtifactName({ existing, slug: "first", extension: "md" })).toBe("0001-first.md");
  });

  it("builds lesson filenames with the html extension", () => {
    const existing = ["0009-recursion.html"];
    expect(nextArtifactName({ existing, slug: "closures", extension: "html" })).toBe(
      "0010-closures.html",
    );
  });
});

describe("renderRecord", () => {
  it("renders the minimal template from LEARNING-RECORD-FORMAT.md", () => {
    const input: LearningRecordInput = {
      title: "Understands closures",
      insight: "Learner explained closures capture variables, not values.",
    };
    expect(renderRecord(input)).toBe(
      "# Understands closures\n\nLearner explained closures capture variables, not values.\n",
    );
  });

  it("appends an Evidence section only when provided", () => {
    const markdown = renderRecord({
      title: "Understands closures",
      insight: "Learner explained closures capture variables, not values.",
      evidence: "Predicted the output of a loop-with-callbacks exercise unaided.",
    });
    expect(markdown).toBe(
      "# Understands closures\n\n" +
        "Learner explained closures capture variables, not values.\n\n" +
        "## Evidence\n\n" +
        "Predicted the output of a loop-with-callbacks exercise unaided.\n",
    );
  });

  it("omits the Evidence section for an empty evidence string", () => {
    const markdown = renderRecord({ title: "T", insight: "One insight.", evidence: "" });
    expect(markdown).not.toContain("## Evidence");
  });
});

describe("validateRecord", () => {
  it("accepts a rendered record", () => {
    const markdown = renderRecord({
      title: "Understands closures",
      insight: "Closures capture variables. That changes what to teach next.",
      evidence: "Answered a quiz. Then another. And another. And one more question.",
    });
    expect(validateRecord(markdown)).toEqual([]);
  });

  it("flags a missing title heading", () => {
    const problems = validateRecord("Just a paragraph with no heading.");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("title heading");
  });

  it("flags an empty body", () => {
    const problems = validateRecord("# Title only\n\n");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("body");
  });

  it("flags a body over three sentences", () => {
    const markdown = "# Title\n\nOne. Two! Three? Four.";
    const problems = validateRecord(markdown);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("sentence");
  });

  it("accepts a body of exactly three sentences", () => {
    expect(validateRecord("# Title\n\nOne. Two. Three.")).toEqual([]);
  });

  it("accepts a body with no terminal punctuation", () => {
    expect(validateRecord("# Title\n\nA single unpunctuated insight")).toEqual([]);
  });

  it("reports both problems for an empty document", () => {
    const problems = validateRecord("");
    expect(problems).toHaveLength(2);
  });

  it("does not count Evidence sentences against the body", () => {
    const markdown = "# Title\n\nOne insight.\n\n## Evidence\n\nA. B. C. D. E.";
    expect(validateRecord(markdown)).toEqual([]);
  });
});
