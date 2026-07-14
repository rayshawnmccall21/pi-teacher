import { describe, expect, it } from "vitest";
import { buildQuizWidget, type QuizWidgetOptions } from "../src/quiz-widget.js";
import { escapeHtml } from "../src/html-escape.js";

const baseMcq = [
  {
    question: "What captures variables?",
    choices: ["Closures", "Constants", "Comments"],
    answer: 0,
    why: "Closures capture the variable binding, not its value.",
  },
];

function build(overrides: Partial<QuizWidgetOptions> = {}): string {
  return buildQuizWidget({ widgetId: "w1", mcq: baseMcq, ...overrides });
}

describe("buildQuizWidget", () => {
  it("wraps output in a pt-quiz section carrying the widget id", () => {
    const html = build();
    expect(html).toContain('<section class="pt-quiz"');
    expect(html).toContain('data-widget-id="w1"');
  });

  it("renders one button per choice", () => {
    const html = build({
      mcq: [{ question: "Q", choices: ["a", "b", "c", "d"], answer: 1, why: "because" }],
    });
    const buttonCount = html.split("<button").length - 1;
    // Four choice buttons plus at least one control button (retry/submit).
    expect(buttonCount).toBeGreaterThanOrEqual(4);
    for (const choice of ["a", "b", "c", "d"]) {
      expect(html).toContain(`>${choice}<`);
    }
  });

  it("renders exactly N choice buttons for N choices", () => {
    const html = build({
      mcq: [{ question: "Q", choices: ["one", "two"], answer: 0, why: "w" }],
    });
    const choiceButtons = html.split('class="pt-choice"').length - 1;
    expect(choiceButtons).toBe(2);
  });

  it("shows the why text escaped in the fragment", () => {
    const html = build({
      mcq: [{ question: "Q", choices: ["a"], answer: 0, why: 'Tags <b> & "quotes"' }],
    });
    expect(html).toContain(escapeHtml('Tags <b> & "quotes"'));
    expect(html).not.toContain('Tags <b> & "quotes"');
  });

  it("places the confidence control before any reveal/feedback element", () => {
    const html = build();
    const confidenceIndex = html.indexOf("pt-confidence");
    const feedbackIndex = html.indexOf("pt-feedback");
    expect(confidenceIndex).toBeGreaterThan(-1);
    expect(feedbackIndex).toBeGreaterThan(-1);
    expect(confidenceIndex).toBeLessThan(feedbackIndex);
  });

  it("offers a low-stakes confidence radio group with three levels", () => {
    const html = build();
    expect(html).toContain('type="radio"');
    const radios = html.split('name="w1-conf-0"').length - 1;
    expect(radios).toBe(3);
  });

  it("uses a polite aria-live region for feedback", () => {
    const html = build();
    expect(html).toContain('aria-live="polite"');
  });

  it("escapes a malicious choice and does not break out of markup", () => {
    const html = build({
      mcq: [
        {
          question: "Q",
          choices: ['"><script>alert(1)</script>', "safe"],
          answer: 1,
          why: "w",
        },
      ],
    });
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("&lt;script&gt;alert(1)");
  });

  it("keeps the correct answer index only inside the JSON data block", () => {
    const html = build({
      mcq: [{ question: "Q", choices: ["a", "b"], answer: 1, why: "w" }],
    });
    expect(html).not.toContain("data-correct");
    const dataStart = html.indexOf('id="w1-data"');
    const dataEnd = html.indexOf("</script>", dataStart);
    const dataBlock = html.slice(dataStart, dataEnd);
    expect(dataBlock).toContain('"answer":1');
  });

  it("embeds config as parseable JSON in the data script block", () => {
    const html = build();
    const marker = 'type="application/json" id="w1-data">';
    const start = html.indexOf(marker) + marker.length;
    const end = html.indexOf("</script>", start);
    const json = html.slice(start, end).replace(/\\u003c/g, "<");
    const parsed = JSON.parse(json) as { mcq: unknown[]; mode: string };
    expect(Array.isArray(parsed.mcq)).toBe(true);
    expect(parsed.mode).toBe("immediate");
  });

  it("renders a textarea for each recall item", () => {
    const html = build({
      recall: [
        {
          question: "Explain closures",
          acceptable: ["capture"],
          modelAnswer: "They capture.",
          why: "w",
        },
        { question: "Explain hoisting", acceptable: ["top"], modelAnswer: "Moved up.", why: "w" },
      ],
    });
    const textareas = html.split("<textarea").length - 1;
    expect(textareas).toBe(2);
  });

  it("escapes recall model answers in the fragment", () => {
    const html = build({
      recall: [{ question: "Q", acceptable: ["x"], modelAnswer: "Use <em>this</em>", why: "w" }],
    });
    expect(html).toContain(escapeHtml("Use <em>this</em>"));
    expect(html).not.toContain("Use <em>this</em>");
  });

  it("defaults to immediate mode when mode is undefined", () => {
    const html = build();
    expect(html).toContain('data-mode="immediate"');
  });

  it("defers per-item reveal in end mode with a check-answers affordance", () => {
    const immediate = build({ mode: "immediate" });
    const end = build({ mode: "end" });
    expect(end).toContain('data-mode="end"');
    expect(end.toLowerCase()).toContain("check answers");
    expect(immediate.toLowerCase()).not.toContain("check answers");
  });

  it("renders MCQs fine when recall is undefined", () => {
    const html = build();
    expect(html).not.toContain("<textarea");
    expect(html).toContain('class="pt-choice"');
  });

  it("respects prefers-reduced-motion in the inline style", () => {
    const html = build();
    expect(html).toContain("prefers-reduced-motion");
  });

  it("includes low-stakes encouraging copy", () => {
    const html = build();
    expect(html.toLowerCase()).toContain("mistakes help you learn");
  });

  it("escapes the widget id used in attributes", () => {
    const html = buildQuizWidget({ widgetId: 'a"b', mcq: baseMcq });
    expect(html).toContain("a&quot;b");
    expect(html).not.toContain('data-widget-id="a"b"');
  });
});
