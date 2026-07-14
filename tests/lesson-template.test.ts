import { describe, expect, it } from "vitest";
import {
  buildLessonHtml,
  wrapStandalonePage,
  sharedLessonCss,
  type LessonOptions,
  type WidgetSpec,
} from "../src/lesson-template.js";

function baseOptions(overrides: Partial<LessonOptions> = {}): LessonOptions {
  return {
    lessonId: "0001-closures",
    title: "Understanding Closures",
    missionTie: "ship your CLI tool",
    sections: [{ heading: "Intro", html: "<p>A closure captures variables.</p>" }],
    retrievalCheck: {
      question: "What does a closure capture?",
      choices: ["Values", "Variables"],
      answer: 1,
      why: "It captures the variable binding, not a snapshot value.",
    },
    primarySource: { label: "MDN Closures", url: "https://developer.mozilla.org/closures" },
    relatedLinks: [{ label: "Scope", href: "0002-scope.html" }],
    ...overrides,
  };
}

describe("buildLessonHtml", () => {
  it("starts with the doctype and ends with a newline", () => {
    const html = buildLessonHtml(baseOptions());
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html.endsWith("\n")).toBe(true);
  });

  it("links the shared stylesheet from the assets directory", () => {
    const html = buildLessonHtml(baseOptions());
    expect(html).toContain('href="../assets/lesson.css"');
  });

  it("carries the escaped lesson id in data-lesson", () => {
    const html = buildLessonHtml(baseOptions({ lessonId: 'a"b' }));
    expect(html).toContain('data-lesson="a&quot;b"');
  });

  it("escapes the title and never emits it raw", () => {
    const html = buildLessonHtml(baseOptions({ title: 'Closures & "x"' }));
    expect(html).toContain("Closures &amp; &quot;x&quot;");
    expect(html).not.toContain('Closures & "x"');
  });

  it("segments sections into paced steps with a live region", () => {
    const html = buildLessonHtml(
      baseOptions({
        sections: [
          { heading: "One", html: "<p>1</p>" },
          { heading: "Two", html: "<p>2</p>" },
        ],
      }),
    );
    const steps = html.match(/class="pt-step[ "]/g) ?? [];
    expect(steps.length).toBe(2);
    expect(html).toContain("Step 1 of 2");
    expect(html).toMatch(/<section class="pt-step"[^>]*hidden/);
  });

  it("includes the primary source, followup reminder, and progress bar", () => {
    const html = buildLessonHtml(baseOptions());
    expect(html).toContain('href="https://developer.mozilla.org/closures"');
    expect(html.toLowerCase()).toContain("followup");
    expect(html).toContain("<progress");
  });

  it("renders the retrieval check as a quiz widget", () => {
    const html = buildLessonHtml(baseOptions());
    expect(html).toContain('data-widget-id="0001-closures-check"');
    expect(html).toContain("pt-quiz");
  });

  it("inserts a fragment for each widget kind", () => {
    const widgets: WidgetSpec[] = [
      {
        kind: "quiz",
        data: { widgetId: "w-q", mcq: [{ question: "Q", choices: ["a"], answer: 0, why: "w" }] },
      },
      {
        kind: "match",
        data: { widgetId: "w-m", pairs: [{ term: "t", definition: "d", why: "w" }] },
      },
      { kind: "flashcards", data: { widgetId: "w-f", cards: [{ front: "f", back: "b" }] } },
      {
        kind: "sim",
        data: {
          widgetId: "w-s",
          params: [{ name: "a", label: "A", min: 0, max: 1, step: 1, value: 0 }],
          predictPrompt: "Guess.",
          computeExpr: "a*x",
        },
      },
    ];
    const html = buildLessonHtml(baseOptions({ widgets }));
    expect(html).toContain("pt-quiz");
    expect(html).toContain("pt-match");
    expect(html).toContain("pt-flash");
    expect(html).toContain("pt-sim");
  });

  it("propagates a throw from an unsafe sim compute expression", () => {
    const widgets: WidgetSpec[] = [
      {
        kind: "sim",
        data: {
          widgetId: "w-s",
          params: [],
          predictPrompt: "Guess.",
          computeExpr: "fetch(1)",
        },
      },
    ];
    expect(() => buildLessonHtml(baseOptions({ widgets }))).toThrow();
  });

  it("renders fine with no widgets", () => {
    const html = buildLessonHtml(baseOptions({ widgets: [] }));
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain('data-lesson="0001-closures"');
  });

  it("renders each related link as an escaped anchor", () => {
    const html = buildLessonHtml(baseOptions());
    expect(html).toContain('href="0002-scope.html"');
    expect(html).toContain(">Scope<");
  });
});

describe("wrapStandalonePage", () => {
  it("inlines the shared css and wraps the body fragment", () => {
    const page = wrapStandalonePage({ title: "Game", bodyHtml: "<div class='x'>hi</div>" });
    expect(page.startsWith("<!doctype html>")).toBe(true);
    expect(page.endsWith("\n")).toBe(true);
    expect(page).toContain(":root");
    expect(page).toContain("<div class='x'>hi</div>");
    expect(page).toContain("<title>Game</title>");
  });

  it("escapes the standalone title", () => {
    const page = wrapStandalonePage({ title: "<x>", bodyHtml: "" });
    expect(page).toContain("<title>&lt;x&gt;</title>");
  });
});

describe("sharedLessonCss re-export", () => {
  it("exposes the shared css through this module", () => {
    expect(sharedLessonCss()).toContain(":root");
  });
});
