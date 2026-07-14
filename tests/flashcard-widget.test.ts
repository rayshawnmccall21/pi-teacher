import { describe, expect, it } from "vitest";
import { buildFlashcards } from "../src/flashcard-widget.js";

const cards = [
  { front: "What is 2+2?", back: "4" },
  { front: "Capital of France?", back: "Paris" },
  { front: "HTTP status for OK?", back: "200" },
];

describe("buildFlashcards", () => {
  it("carries a deck of length N in the JSON payload", () => {
    const html = buildFlashcards({ widgetId: "deck-1", cards });
    const json = html.slice(html.indexOf('type="application/json"'));
    const start = json.indexOf(">") + 1;
    const end = json.indexOf("</script>", start);
    const parsed = JSON.parse(json.slice(start, end).trim());
    expect(parsed.cards).toHaveLength(cards.length);
  });

  it("renders the card as a button element", () => {
    const html = buildFlashcards({ widgetId: "deck-1", cards });
    expect(html).toMatch(/<button[^>]*class="[^"]*pt-card[^"]*"/);
  });

  it("gates the transform behind a prefers-reduced-motion no-preference media query", () => {
    const html = buildFlashcards({ widgetId: "deck-1", cards });
    expect(html).toMatch(/@media\s*\(prefers-reduced-motion:\s*no-preference\)/);
    const media = html.slice(html.indexOf("prefers-reduced-motion"));
    expect(media).toContain("transform");
  });

  it("escapes HTML in the back of a card rather than emitting it raw", () => {
    const html = buildFlashcards({
      widgetId: "w",
      cards: [{ front: "F", back: "<em>bold</em>" }],
    });
    expect(html).toContain("&lt;em&gt;bold&lt;/em&gt;");
    expect(html).not.toContain("<em>bold</em>");
  });

  it("escapes the front text", () => {
    const html = buildFlashcards({
      widgetId: "w",
      cards: [{ front: "A & <B>", back: "b" }],
    });
    expect(html).toContain("A &amp; &lt;B&gt;");
    expect(html).not.toContain("<B>");
  });

  it("renders empty faces for an empty deck without throwing", () => {
    const html = buildFlashcards({ widgetId: "empty", cards: [] });
    expect(html).toContain('<span class="front"></span>');
    expect(html).toContain('<span class="back"></span>');
  });
});
