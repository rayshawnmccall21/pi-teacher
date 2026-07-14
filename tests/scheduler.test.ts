import { describe, expect, it } from "vitest";
import {
  addCard,
  applyReview,
  dueCards,
  dueSummary,
  emptyDeck,
  newCardState,
  parseDeck,
  recordReview,
  retrievability,
  serializeDeck,
  type Card,
  type Deck,
} from "../src/scheduler.js";

const NOW = new Date("2026-07-13T12:00:00.000Z");
const ONE_DAY_MS = 86_400_000;

function daysFrom(base: Date, days: number): Date {
  return new Date(base.getTime() + days * ONE_DAY_MS);
}

function makeCard(id = "manual:tdd"): Card {
  return {
    id,
    kind: "manual",
    front: "What is TDD?",
    back: "Red, green, refactor.",
    source: { file: "learning/GLOSSARY.md", anchor: "TDD" },
    state: newCardState(NOW),
  };
}

describe("emptyDeck", () => {
  it("returns a version-1 deck with no cards or log entries", () => {
    expect(emptyDeck()).toEqual({ version: 1, cards: [], reviewLog: [] });
  });
});

describe("newCardState", () => {
  it("is due immediately with SM-2 starting values", () => {
    const state = newCardState(NOW);
    expect(state).toEqual({
      stabilityDays: 1,
      ease: 2.5,
      due: "2026-07-13T12:00:00.000Z",
      lastReview: null,
      reps: 0,
      lapses: 0,
    });
  });
});

describe("retrievability", () => {
  it("is 0 for a never-reviewed card so it sorts first", () => {
    expect(retrievability(newCardState(NOW), NOW)).toBe(0);
  });

  it("is 1 immediately after a review", () => {
    const state = { ...newCardState(NOW), lastReview: NOW.toISOString() };
    expect(retrievability(state, NOW)).toBe(1);
  });

  it("halves when elapsed days equal nine times the stability", () => {
    const state = { ...newCardState(NOW), stabilityDays: 1, lastReview: NOW.toISOString() };
    expect(retrievability(state, daysFrom(NOW, 9))).toBeCloseTo(0.5);
  });

  it("clamps a future lastReview to zero elapsed days", () => {
    const state = { ...newCardState(NOW), lastReview: daysFrom(NOW, 2).toISOString() };
    expect(retrievability(state, NOW)).toBe(1);
  });
});

describe("applyReview", () => {
  it("grows the interval by ease on good", () => {
    const next = applyReview({ card: makeCard(), grade: "good", now: NOW });
    expect(next.state.stabilityDays).toBeCloseTo(2.5);
    expect(next.state.ease).toBeCloseTo(2.5);
    expect(next.state.due).toBe(daysFrom(NOW, 2.5).toISOString());
    expect(next.state.lastReview).toBe(NOW.toISOString());
    expect(next.state.reps).toBe(1);
    expect(next.state.lapses).toBe(0);
  });

  it("resets the interval to one day and counts a lapse on again", () => {
    const card = makeCard();
    let current = card;
    for (const grade of ["good", "good"] as const) {
      current = applyReview({ card: current, grade, now: NOW });
    }
    expect(current.state.stabilityDays).toBeGreaterThan(1);
    const lapsed = applyReview({ card: current, grade: "again", now: NOW });
    expect(lapsed.state.stabilityDays).toBe(1);
    expect(lapsed.state.lapses).toBe(1);
    expect(lapsed.state.ease).toBeCloseTo(2.3);
  });

  it("multiplies the interval by 1.2 and eases off on hard", () => {
    const next = applyReview({ card: makeCard(), grade: "hard", now: NOW });
    expect(next.state.stabilityDays).toBeCloseTo(1.2);
    expect(next.state.ease).toBeCloseTo(2.35);
  });

  it("adds the easy bonus and raises ease on easy", () => {
    const next = applyReview({ card: makeCard(), grade: "easy", now: NOW });
    expect(next.state.stabilityDays).toBeCloseTo(3.25);
    expect(next.state.ease).toBeCloseTo(2.65);
  });

  it("clamps ease at the 2.8 ceiling under repeated easy", () => {
    let card = makeCard();
    for (let i = 0; i < 5; i += 1) {
      card = applyReview({ card, grade: "easy", now: NOW });
    }
    expect(card.state.ease).toBe(2.8);
  });

  it("clamps ease at the 1.3 floor under repeated again", () => {
    let card = makeCard();
    for (let i = 0; i < 10; i += 1) {
      card = applyReview({ card, grade: "again", now: NOW });
    }
    expect(card.state.ease).toBe(1.3);
    expect(card.state.lapses).toBe(10);
  });

  it("never schedules an interval below one day", () => {
    const card = makeCard();
    const shaky: Card = { ...card, state: { ...card.state, stabilityDays: 0.5 } };
    const next = applyReview({ card: shaky, grade: "hard", now: NOW });
    expect(next.state.stabilityDays).toBe(1);
  });

  it("grows the interval strictly monotonically under repeated good", () => {
    let card = makeCard();
    const intervals: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      card = applyReview({ card, grade: "good", now: NOW });
      intervals.push(card.state.stabilityDays);
    }
    for (let i = 1; i < intervals.length; i += 1) {
      expect(intervals[i]).toBeGreaterThan(intervals[i - 1] ?? Number.POSITIVE_INFINITY);
    }
  });

  it("returns a new card without mutating the input", () => {
    const card = makeCard();
    const before = JSON.parse(JSON.stringify(card));
    const next = applyReview({ card, grade: "good", now: NOW });
    expect(next).not.toBe(card);
    expect(card).toEqual(before);
  });
});

describe("dueCards", () => {
  function threeCardDeck(): Deck {
    const fresh = makeCard("manual:fresh");
    const reviewed: Card = {
      ...makeCard("manual:reviewed"),
      state: {
        ...newCardState(NOW),
        lastReview: daysFrom(NOW, -3).toISOString(),
        due: daysFrom(NOW, -1).toISOString(),
      },
    };
    const future: Card = {
      ...makeCard("manual:future"),
      state: { ...newCardState(NOW), due: daysFrom(NOW, 5).toISOString() },
    };
    return { version: 1, cards: [reviewed, fresh, future], reviewLog: [] };
  }

  it("excludes cards not yet due", () => {
    const due = dueCards(threeCardDeck(), NOW);
    expect(due.map((card) => card.id)).not.toContain("manual:future");
  });

  it("sorts the most-forgotten (lowest retrievability) first", () => {
    const due = dueCards(threeCardDeck(), NOW);
    expect(due.map((card) => card.id)).toEqual(["manual:fresh", "manual:reviewed"]);
  });

  it("applies the optional limit", () => {
    const due = dueCards(threeCardDeck(), NOW, 1);
    expect(due).toHaveLength(1);
    expect(due[0]?.id).toBe("manual:fresh");
  });

  it("returns everything due when no limit is given", () => {
    expect(dueCards(threeCardDeck(), NOW)).toHaveLength(2);
  });
});

describe("dueSummary", () => {
  it("counts due and overdue cards and names the next front", () => {
    const overdue: Card = {
      ...makeCard("manual:overdue"),
      state: { ...newCardState(NOW), due: daysFrom(NOW, -2).toISOString() },
    };
    const justDue: Card = {
      ...makeCard("manual:just-due"),
      front: "Just due front",
      state: {
        ...newCardState(NOW),
        due: daysFrom(NOW, -0.5).toISOString(),
        lastReview: daysFrom(NOW, -1).toISOString(),
      },
    };
    const deck: Deck = { version: 1, cards: [justDue, overdue], reviewLog: [] };
    const summary = dueSummary(deck, NOW);
    expect(summary.due).toBe(2);
    expect(summary.overdue).toBe(1);
    expect(summary.next).toBe(overdue.front);
  });

  it("reports null next for an empty deck", () => {
    expect(dueSummary(emptyDeck(), NOW)).toEqual({ due: 0, overdue: 0, next: null });
  });
});

describe("serializeDeck and parseDeck", () => {
  it("round-trips a deck through serialize and parse", () => {
    const deck = recordReview({
      deck: addCard({ deck: emptyDeck(), card: makeCard() }),
      card: makeCard(),
      grade: "good",
      now: NOW,
    });
    expect(parseDeck(serializeDeck(deck))).toEqual(deck);
  });

  it("serializes stable two-space JSON with a trailing newline", () => {
    const json = serializeDeck(emptyDeck());
    expect(json.endsWith("\n")).toBe(true);
    expect(json).toContain('  "version": 1');
  });

  it("returns an empty deck for invalid JSON", () => {
    expect(parseDeck("not json {")).toEqual(emptyDeck());
  });

  it("returns an empty deck for non-object JSON", () => {
    expect(parseDeck("[1, 2]")).toEqual(emptyDeck());
    expect(parseDeck("42")).toEqual(emptyDeck());
  });

  it("returns an empty deck for a wrong version", () => {
    expect(parseDeck('{"version": 2, "cards": [], "reviewLog": []}')).toEqual(emptyDeck());
  });

  it("returns an empty deck when cards or reviewLog are not arrays", () => {
    expect(parseDeck('{"version": 1, "cards": {}, "reviewLog": []}')).toEqual(emptyDeck());
    expect(parseDeck('{"version": 1, "cards": [], "reviewLog": "x"}')).toEqual(emptyDeck());
  });

  it("drops malformed cards and log entries but keeps valid ones", () => {
    const valid = makeCard();
    const deck: Deck = {
      version: 1,
      cards: [valid],
      reviewLog: [{ cardId: valid.id, at: NOW.toISOString(), grade: "good" }],
    };
    const raw = JSON.parse(serializeDeck(deck));
    raw.cards.push({ id: "broken" });
    raw.cards.push({ ...valid, kind: "bogus" });
    raw.cards.push({ ...valid, state: { stabilityDays: "one" } });
    raw.cards.push(null);
    raw.reviewLog.push({ cardId: valid.id, at: NOW.toISOString(), grade: "meh" });
    raw.reviewLog.push("junk");
    expect(parseDeck(JSON.stringify(raw))).toEqual(deck);
  });
});

describe("addCard", () => {
  it("appends a card to a new deck without mutating the old one", () => {
    const deck = emptyDeck();
    const next = addCard({ deck, card: makeCard() });
    expect(next.cards).toHaveLength(1);
    expect(deck.cards).toHaveLength(0);
  });

  it("is a no-op when the card id already exists", () => {
    const deck = addCard({ deck: emptyDeck(), card: makeCard() });
    const again = addCard({ deck, card: { ...makeCard(), front: "changed" } });
    expect(again).toBe(deck);
  });
});

describe("recordReview", () => {
  it("replaces the reviewed card and appends a log entry", () => {
    const card = makeCard();
    const other = makeCard("manual:other");
    const deck = addCard({ deck: addCard({ deck: emptyDeck(), card }), card: other });
    const next = recordReview({ deck, card, grade: "easy", now: NOW });
    const reviewed = next.cards.find((entry) => entry.id === card.id);
    expect(reviewed?.state.reps).toBe(1);
    expect(next.cards.find((entry) => entry.id === other.id)).toEqual(other);
    expect(next.reviewLog).toEqual([{ cardId: card.id, at: NOW.toISOString(), grade: "easy" }]);
  });

  it("does not mutate the input deck", () => {
    const card = makeCard();
    const deck = addCard({ deck: emptyDeck(), card });
    recordReview({ deck, card, grade: "again", now: NOW });
    expect(deck.reviewLog).toHaveLength(0);
    expect(deck.cards[0]?.state.reps).toBe(0);
  });
});
