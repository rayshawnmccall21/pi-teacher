import { describe, expect, it } from "vitest";
import { buildMatchGame, type MatchGameOptions } from "../src/match-game.js";

const basePairs = [
  { term: "Closure", definition: "Function plus captured scope", why: "It remembers variables." },
  { term: "Hoisting", definition: "Declarations move up", why: "Vars are declared first." },
  { term: "Promise", definition: "Future value wrapper", why: "It resolves later." },
  { term: "Callback", definition: "Function passed as an argument", why: "It runs on completion." },
];

function build(overrides: Partial<MatchGameOptions> = {}): string {
  return buildMatchGame({ widgetId: "match-1", pairs: basePairs, ...overrides });
}

describe("buildMatchGame", () => {
  it("emits eight buttons for four pairs, none disabled initially", () => {
    const html = build();
    const buttons = html.match(/<button\b/g) ?? [];
    expect(buttons).toHaveLength(basePairs.length * 2);
    expect(html).not.toContain("disabled");
  });

  it("keeps the correct mapping only in the JSON block, not on data-match button attrs", () => {
    const html = build();
    expect(html).not.toContain("data-match");
    const json = html.slice(html.indexOf('type="application/json"'));
    expect(json).toContain("Function plus captured scope");
  });

  it("includes every why, escaped", () => {
    const html = buildMatchGame({
      widgetId: "w",
      pairs: [{ term: "T", definition: "D", why: "Because 1 < 2 & true" }],
    });
    expect(html).toContain("Because 1 &lt; 2 &amp; true");
    expect(html).not.toContain("Because 1 < 2 & true");
  });

  it("escapes a term containing ampersand and angle bracket", () => {
    const html = buildMatchGame({
      widgetId: "w",
      pairs: [{ term: "A & <B>", definition: "D", why: "W." }],
    });
    expect(html).toContain("A &amp; &lt;B&gt;");
    expect(html).not.toContain("<B>");
  });

  it("gives the score region an aria-live attribute", () => {
    expect(build()).toMatch(/aria-live="[^"]*"/);
  });

  it("shows the interleaveNote escaped when provided", () => {
    const html = build({ interleaveNote: "Mix <these> & those" });
    expect(html).toContain("Mix &lt;these&gt; &amp; those");
    expect(html).not.toContain("Mix <these>");
  });
});
