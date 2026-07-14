import { describe, expect, it } from "vitest";
import { buildSim, type SimParam, type SimTemplateOptions } from "../src/sim-template.js";
import { escapeHtml } from "../src/html-escape.js";

const baseParams: SimParam[] = [
  { name: "a", label: "Amplitude", min: 0, max: 5, step: 0.1, value: 1 },
  { name: "b", label: "Frequency", min: 0, max: 10, step: 0.5, value: 2 },
  { name: "c", label: "Phase", min: -3, max: 3, step: 0.25, value: 0 },
];

function build(overrides: Partial<SimTemplateOptions> = {}): string {
  return buildSim({
    widgetId: "sim1",
    params: baseParams,
    predictPrompt: "Predict the shape before you drag.",
    computeExpr: "a*Math.sin(b*x)",
    ...overrides,
  });
}

describe("buildSim", () => {
  it("renders one range input paired with an output per param", () => {
    const html = build();
    const ranges = html.split('type="range"').length - 1;
    const outputs = html.split("<output").length - 1;
    expect(ranges).toBe(3);
    expect(outputs).toBe(3);
  });

  it("wraps output in a pt-sim section carrying the widget id", () => {
    const html = build();
    expect(html).toContain('<section class="pt-sim"');
    expect(html).toContain('data-widget-id="sim1"');
  });

  it("shows the predict prompt before the sliders are enabled", () => {
    const html = build();
    const promptIndex = html.indexOf(escapeHtml("Predict the shape before you drag."));
    const firstRangeIndex = html.indexOf('type="range"');
    expect(promptIndex).toBeGreaterThan(-1);
    expect(promptIndex).toBeLessThan(firstRangeIndex);
    // Sliders start disabled (guided exploration), enabled only after predicting.
    expect(html).toContain("aria-disabled");
    expect(html).toContain("disabled");
  });

  it("succeeds and embeds a Math-based compute expression", () => {
    const html = build({ computeExpr: "a*Math.sin(b*x)" });
    const marker = 'type="application/json" id="sim1-data">';
    const start = html.indexOf(marker) + marker.length;
    const end = html.indexOf("</script>", start);
    const json = html.slice(start, end).replace(/\\u003c/g, "<");
    const parsed = JSON.parse(json) as { expr: string; params: unknown[] };
    expect(parsed.expr).toBe("a*Math.sin(b*x)");
    expect(Array.isArray(parsed.params)).toBe(true);
  });

  it("throws on an expression that calls fetch", () => {
    expect(() => build({ computeExpr: "fetch(1)" })).toThrow();
  });

  it("throws on an expression that references window after a separator", () => {
    expect(() => build({ computeExpr: "a;window" })).toThrow();
  });

  it("throws on a bare forbidden identifier that passes the char whitelist", () => {
    expect(() => build({ computeExpr: "window" })).toThrow();
  });

  it("throws on an expression containing an assignment", () => {
    expect(() => build({ computeExpr: "x=1" })).toThrow();
  });

  it("throws on an expression using bracket access", () => {
    expect(() => build({ computeExpr: "a[0]" })).toThrow();
  });

  it("throws on an out-of-whitelist character", () => {
    expect(() => build({ computeExpr: "a!b" })).toThrow();
  });

  it("exposes a canvas text summary node for screen readers", () => {
    const html = build();
    expect(html).toContain('class="pt-sim-summary"');
    expect(html).toContain('aria-live="polite"');
  });

  it("escapes a label containing angle brackets", () => {
    const html = build({
      params: [{ name: "a", label: "<b>amp</b>", min: 0, max: 1, step: 1, value: 0 }],
    });
    expect(html).toContain(escapeHtml("<b>amp</b>"));
    expect(html).not.toContain("<b>amp</b>");
  });

  it("escapes the widget id used in attributes", () => {
    const html = build({ widgetId: 'a"b' });
    expect(html).toContain("a&quot;b");
    expect(html).not.toContain('data-widget-id="a"b"');
  });

  it("respects prefers-reduced-motion in the inline style", () => {
    const html = build();
    expect(html).toContain("prefers-reduced-motion");
  });
});
