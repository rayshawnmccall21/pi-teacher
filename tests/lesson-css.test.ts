import { describe, expect, it } from "vitest";
import { sharedLessonCss } from "../src/lesson-css.js";

describe("sharedLessonCss", () => {
  it("returns a non-empty string", () => {
    const css = sharedLessonCss();
    expect(typeof css).toBe("string");
    expect(css.length).toBeGreaterThan(0);
  });

  it("declares design tokens on :root including an accent custom property", () => {
    const css = sharedLessonCss();
    expect(css).toContain(":root");
    expect(css).toContain("--accent");
  });

  it("disables transitions under prefers-reduced-motion", () => {
    expect(sharedLessonCss()).toContain("prefers-reduced-motion");
  });

  it("provides a dark palette under prefers-color-scheme: dark", () => {
    expect(sharedLessonCss()).toContain("prefers-color-scheme: dark");
  });

  it("includes print styles", () => {
    expect(sharedLessonCss()).toContain("@media print");
  });
});
