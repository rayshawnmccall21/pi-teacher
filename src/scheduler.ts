/**
 * Spaced-repetition engine for pi-teacher's retrieval practice.
 *
 * SM-2-derived expanding intervals decide *when* a card comes back; an
 * FSRS-style retrievability curve decides *which* due card to show first
 * (most-forgotten wins). Pure functions only — every time-dependent function
 * takes `now` as a parameter, and decks are plain JSON persisted by the
 * caller at `.pi-teacher/deck.json`.
 *
 * @packageDocumentation
 */

/** How the learner graded their recall of a card during review. */
export type ReviewGrade = "again" | "hard" | "good" | "easy";

/** Scheduling state for a single card. */
export interface CardState {
  /** Current interval length in days; grows with successful reviews. */
  stabilityDays: number;
  /** SM-2 ease factor multiplying the interval on a good review. */
  ease: number;
  /** ISO timestamp at which the card next comes due. */
  due: string;
  /** ISO timestamp of the most recent review, or null if never reviewed. */
  lastReview: string | null;
  /** Total reviews recorded for this card. */
  reps: number;
  /** Times the card was forgotten (graded "again"). */
  lapses: number;
}

/** Pointer back to the workspace file a card was harvested from. */
export interface CardSource {
  /** Workspace-relative path of the originating file. */
  file: string;
  /** Term or heading inside the file the card was derived from. */
  anchor: string;
}

/** A single retrieval-practice flashcard. */
export interface Card {
  /** Stable identifier, e.g. `glossary:progressive-overload`. */
  id: string;
  /** Where the card came from: the glossary, a learning record, or by hand. */
  kind: "glossary" | "record" | "manual";
  /** Prompt shown to the learner. */
  front: string;
  /** Expected answer revealed after recall. */
  back: string;
  /** Provenance of the card in the learning workspace. */
  source: CardSource;
  /** Current scheduling state. */
  state: CardState;
}

/** One graded review, appended to the deck's audit log. */
export interface ReviewLogEntry {
  /** Id of the card that was reviewed. */
  cardId: string;
  /** ISO timestamp of the review. */
  at: string;
  /** Grade the learner gave themselves. */
  grade: ReviewGrade;
}

/** The persisted deck: all cards plus the full review history. */
export interface Deck {
  /** Schema version guarding forwards-compatible persistence. */
  version: 1;
  /** Every card in the deck. */
  cards: Card[];
  /** Append-only history of graded reviews. */
  reviewLog: ReviewLogEntry[];
}

/** Counts of what is waiting for review right now. */
export interface DueSummary {
  /** Number of cards currently due. */
  due: number;
  /** Number of due cards whose due date passed more than a day ago. */
  overdue: number;
  /** Front of the most-forgotten due card, or null when nothing is due. */
  next: string | null;
}

/** Milliseconds in one day, for interval arithmetic. */
const MS_PER_DAY = 86_400_000;

/** FSRS scaling constant: retrievability halves at t = 9 × stability. */
const FORGETTING_FACTOR = 9;

/** Starting SM-2 ease factor for a new card. */
const INITIAL_EASE = 2.5;

/** Lower bound of the ease factor ("ease hell" floor). */
const EASE_MIN = 1.3;

/** Upper bound of the ease factor. */
const EASE_MAX = 2.8;

/** Ease penalty applied when a card is forgotten. */
const AGAIN_EASE_PENALTY = 0.2;

/** Ease penalty applied when recall was hard. */
const HARD_EASE_PENALTY = 0.15;

/** Ease reward applied when recall was easy. */
const EASY_EASE_BONUS = 0.15;

/** Interval multiplier for a hard review. */
const HARD_INTERVAL_MULTIPLIER = 1.2;

/** Extra interval multiplier on top of ease for an easy review. */
const EASY_INTERVAL_BONUS = 1.3;

/** Indentation width for the persisted deck JSON. */
const JSON_INDENT = 2;

/**
 * Creates a fresh, empty version-1 deck.
 *
 * @returns A deck with no cards and no review history.
 *
 * @example
 * emptyDeck() returns `{ version: 1, cards: [], reviewLog: [] }`.
 */
export function emptyDeck(): Deck {
  return { version: 1, cards: [], reviewLog: [] };
}

/**
 * Builds the scheduling state for a brand-new card: due immediately.
 *
 * @param now - The current time; becomes the card's first due date.
 *
 * @returns A state with one day of stability, ease 2.5, and no history.
 *
 * @example
 * newCardState(new Date("2026-07-13T12:00:00Z")) is due at that instant.
 */
export function newCardState(now: Date): CardState {
  return {
    stabilityDays: 1,
    ease: INITIAL_EASE,
    due: now.toISOString(),
    lastReview: null,
    reps: 0,
    lapses: 0,
  };
}

/**
 * Estimates recall probability with the FSRS curve R = (1 + t/(9·S))⁻¹.
 *
 * A never-reviewed card returns 0 so it sorts ahead of everything else in
 * the review queue. Elapsed time is clamped to zero for clock skew.
 *
 * @param state - The card's scheduling state.
 * @param now - The current time.
 *
 * @returns Recall probability in [0, 1]; 0 for unreviewed cards.
 *
 * @example
 * With stability 1 and a review 9 days ago, retrievability is 0.5.
 */
export function retrievability(state: CardState, now: Date): number {
  if (state.lastReview === null) {
    return 0;
  }
  const elapsedMs = now.getTime() - new Date(state.lastReview).getTime();
  const elapsedDays = Math.max(0, elapsedMs / MS_PER_DAY);
  const recall = 1 / (1 + elapsedDays / (FORGETTING_FACTOR * state.stabilityDays));
  return Math.max(0, recall);
}

/** Raw interval and ease produced by grading a card, before clamping. */
interface GradeOutcome {
  /** Proposed next interval in days. */
  intervalDays: number;
  /** Proposed next ease factor. */
  ease: number;
  /** Whether this grade counts as a lapse. */
  lapse: boolean;
}

// Maps a grade to its SM-2 interval/ease adjustment.
function gradeOutcome(state: CardState, grade: ReviewGrade): GradeOutcome {
  switch (grade) {
    case "again":
      return { intervalDays: 1, ease: state.ease - AGAIN_EASE_PENALTY, lapse: true };
    case "hard":
      return {
        intervalDays: state.stabilityDays * HARD_INTERVAL_MULTIPLIER,
        ease: state.ease - HARD_EASE_PENALTY,
        lapse: false,
      };
    case "good":
      return { intervalDays: state.stabilityDays * state.ease, ease: state.ease, lapse: false };
    case "easy":
      return {
        intervalDays: state.stabilityDays * state.ease * EASY_INTERVAL_BONUS,
        ease: state.ease + EASY_EASE_BONUS,
        lapse: false,
      };
  }
}

// Clamps an ease factor into [EASE_MIN, EASE_MAX].
function clampEase(ease: number): number {
  return Math.min(EASE_MAX, Math.max(EASE_MIN, ease));
}

/**
 * Applies one graded review and returns the rescheduled card.
 *
 * The input card is not mutated. Grades follow SM-2: "again" resets the
 * interval to one day and counts a lapse; "hard" multiplies it by 1.2;
 * "good" by the ease factor; "easy" by ease × 1.3. Ease shifts by grade and
 * is clamped to [1.3, 2.8]; the interval never drops below one day.
 *
 * @param opts - The card being reviewed, the grade given, and the current time.
 *
 * @returns A new card whose state reflects the review.
 *
 * @example
 * Grading a fresh card "good" reschedules it 2.5 days out (1 day × ease 2.5).
 */
export function applyReview(opts: { card: Card; grade: ReviewGrade; now: Date }): Card {
  const { card, grade, now } = opts;
  const outcome = gradeOutcome(card.state, grade);
  const intervalDays = Math.max(1, outcome.intervalDays);
  const state: CardState = {
    stabilityDays: intervalDays,
    ease: clampEase(outcome.ease),
    due: new Date(now.getTime() + intervalDays * MS_PER_DAY).toISOString(),
    lastReview: now.toISOString(),
    reps: card.state.reps + 1,
    lapses: card.state.lapses + (outcome.lapse ? 1 : 0),
  };
  return { ...card, state };
}

/**
 * Lists the cards due for review, most-forgotten first.
 *
 * A card is due when its due timestamp is at or before `now`. Ordering is
 * ascending {@link retrievability}, so never-reviewed cards (R = 0) lead.
 *
 * @param deck - The deck to query.
 * @param now - The current time.
 * @param limit - Optional cap on how many cards to return.
 *
 * @returns The due cards in review order, truncated to `limit` when given.
 *
 * @example
 * dueCards(deck, now, 5) returns at most five cards, weakest memory first.
 */
export function dueCards(deck: Deck, now: Date, limit?: number): Card[] {
  const due = deck.cards
    .filter((card) => new Date(card.state.due).getTime() <= now.getTime())
    .sort((a, b) => retrievability(a.state, now) - retrievability(b.state, now));
  return limit === undefined ? due : due.slice(0, limit);
}

/**
 * Summarises the review queue for status lines and reports.
 *
 * @param deck - The deck to summarise.
 * @param now - The current time.
 *
 * @returns Due and overdue counts plus the front of the next card, if any.
 *
 * @example
 * An empty deck summarises as `{ due: 0, overdue: 0, next: null }`.
 */
export function dueSummary(deck: Deck, now: Date): DueSummary {
  const due = dueCards(deck, now);
  const overdue = due.filter(
    (card) => now.getTime() - new Date(card.state.due).getTime() > MS_PER_DAY,
  ).length;
  const first = due[0];
  return { due: due.length, overdue, next: first === undefined ? null : first.front };
}

// Narrows an unknown value to a plain string-keyed record.
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// Narrows an unknown value to an array without assuming element types.
function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

// Narrows an unknown value to a valid review grade.
function isReviewGrade(value: unknown): value is ReviewGrade {
  return value === "again" || value === "hard" || value === "good" || value === "easy";
}

// Narrows an unknown value to a card kind.
function isCardKind(value: unknown): value is Card["kind"] {
  return value === "glossary" || value === "record" || value === "manual";
}

// Narrows an unknown value to a card source pointer.
function isCardSource(value: unknown): value is CardSource {
  return (
    isRecord(value) && typeof value["file"] === "string" && typeof value["anchor"] === "string"
  );
}

// Narrows an unknown value to a card scheduling state.
function isCardState(value: unknown): value is CardState {
  return (
    isRecord(value) &&
    typeof value["stabilityDays"] === "number" &&
    typeof value["ease"] === "number" &&
    typeof value["due"] === "string" &&
    (value["lastReview"] === null || typeof value["lastReview"] === "string") &&
    typeof value["reps"] === "number" &&
    typeof value["lapses"] === "number"
  );
}

// Narrows an unknown value to a well-formed card.
function isCard(value: unknown): value is Card {
  return (
    isRecord(value) &&
    typeof value["id"] === "string" &&
    isCardKind(value["kind"]) &&
    typeof value["front"] === "string" &&
    typeof value["back"] === "string" &&
    isCardSource(value["source"]) &&
    isCardState(value["state"])
  );
}

// Narrows an unknown value to a well-formed review log entry.
function isReviewLogEntry(value: unknown): value is ReviewLogEntry {
  return (
    isRecord(value) &&
    typeof value["cardId"] === "string" &&
    typeof value["at"] === "string" &&
    isReviewGrade(value["grade"])
  );
}

// Parses JSON without throwing; malformed input yields undefined.
function safeJsonParse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

/**
 * Parses a persisted deck, tolerating corruption.
 *
 * Invalid JSON, a non-object root, a wrong version, or non-array card/log
 * collections all yield an empty deck. Individual malformed cards and log
 * entries are dropped while the valid remainder is kept.
 *
 * @param json - Raw contents of `.pi-teacher/deck.json`.
 *
 * @returns The recovered deck, or an empty deck when unrecoverable.
 *
 * @example
 * parseDeck("not json") returns the same shape as emptyDeck().
 */
export function parseDeck(json: string): Deck {
  const parsed = safeJsonParse(json);
  if (!isRecord(parsed) || parsed["version"] !== 1) {
    return emptyDeck();
  }
  const cards = parsed["cards"];
  const reviewLog = parsed["reviewLog"];
  if (!isUnknownArray(cards) || !isUnknownArray(reviewLog)) {
    return emptyDeck();
  }
  return {
    version: 1,
    cards: cards.filter(isCard),
    reviewLog: reviewLog.filter(isReviewLogEntry),
  };
}

/**
 * Serialises a deck as stable two-space-indented JSON.
 *
 * @param deck - The deck to persist.
 *
 * @returns Pretty-printed JSON ending in a trailing newline.
 *
 * @example
 * serializeDeck(emptyDeck()) yields a JSON document ending with a newline.
 */
export function serializeDeck(deck: Deck): string {
  return `${JSON.stringify(deck, null, JSON_INDENT)}\n`;
}

/**
 * Adds a card to the deck, returning a new deck.
 *
 * Adding an id that already exists is a no-op: the original deck is
 * returned unchanged, preserving the existing card's review history.
 *
 * @param opts - The deck to extend and the card to add.
 *
 * @returns A new deck containing the card, or the same deck on duplicates.
 *
 * @example
 * Adding the same card twice leaves the deck with a single copy.
 */
export function addCard(opts: { deck: Deck; card: Card }): Deck {
  const { deck, card } = opts;
  if (deck.cards.some((existing) => existing.id === card.id)) {
    return deck;
  }
  return { ...deck, cards: [...deck.cards, card] };
}

/**
 * Records a graded review: reschedules the card and logs the grade.
 *
 * The reviewed card is replaced by its {@link applyReview} result and an
 * entry is appended to the review log. The input deck is not mutated.
 *
 * @param opts - The deck, the card being reviewed, the grade, and the current time.
 *
 * @returns A new deck reflecting the review.
 *
 * @example
 * Recording a "good" review bumps the card's reps and appends one log entry.
 */
export function recordReview(opts: {
  deck: Deck;
  card: Card;
  grade: ReviewGrade;
  now: Date;
}): Deck {
  const { deck, card, grade, now } = opts;
  const reviewed = applyReview({ card, grade, now });
  return {
    ...deck,
    cards: deck.cards.map((existing) => (existing.id === card.id ? reviewed : existing)),
    reviewLog: [...deck.reviewLog, { cardId: card.id, at: now.toISOString(), grade }],
  };
}
