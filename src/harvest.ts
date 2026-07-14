/**
 * Harvests retrieval-practice cards from the durable learning workspace.
 *
 * The glossary at `learning/GLOSSARY.md` (see
 * `skills/pi-teacher/GLOSSARY-FORMAT.md`) and the learning records under
 * `learning/learning-records/NNNN-slug.md` are the workspace's compressed
 * knowledge; this module derives scheduler cards from them and detects which
 * sources have not been harvested into the deck yet. Pure functions only —
 * callers do all file I/O.
 *
 * @packageDocumentation
 */

import { newCardState, type Card, type Deck } from "./scheduler.js";

/** One term/definition pair parsed from the workspace glossary. */
export interface GlossaryEntry {
  /** The canonical term, exactly as written in the glossary. */
  term: string;
  /** The tight one-or-two-sentence definition of the term. */
  definition: string;
}

/** Workspace-relative path of the glossary cards are anchored to. */
const GLOSSARY_FILE = "learning/GLOSSARY.md";

/** Bold marker opening a glossary term line. */
const TERM_OPENER = "**";

/** Bold-plus-colon marker closing a glossary term. */
const TERM_CLOSER = "**:";

/** Matches lines that end a definition: blanks, headings, and `_Avoid_` aliases. */
const TERMINATOR_PATTERN = /^(?:#|_|$)/;

/** Matches a `##`/`###` heading, capturing the heading text (not the `#` title). */
const HEADING_PATTERN = /^#{2,3}\s+(.+)$/;

/** Marks the start of an `_Avoid_` alias line, excluded from every definition. */
const AVOID_OPENER = "_";

/** Heading texts (case-insensitive) that are structural, never terms. */
const STRUCTURAL_HEADINGS = new Set(["glossary", "terms", "table of contents"]);

/** Matches a learning-record filename, capturing its sequence number. */
const RECORD_NAME_PATTERN = /^(\d{4})-.*\.md$/;

/** A glossary entry still being accumulated line by line. */
interface DraftEntry {
  /** Term the draft belongs to. */
  term: string;
  /** Definition lines collected so far. */
  parts: string[];
}

// Finalises a draft into the entry list, skipping empty terms/definitions.
function finishDraft(entries: GlossaryEntry[], draft: DraftEntry | null): void {
  if (draft === null) {
    return;
  }
  const definition = draft.parts.join(" ").trim();
  if (draft.term !== "" && definition !== "") {
    entries.push({ term: draft.term, definition });
  }
}

// Starts a draft from a `**Term**:` line, or returns null for any other line.
function parseTermLine(trimmed: string): DraftEntry | null {
  if (!trimmed.startsWith(TERM_OPENER)) {
    return null;
  }
  const closer = trimmed.indexOf(TERM_CLOSER, TERM_OPENER.length);
  if (closer <= TERM_OPENER.length) {
    return null;
  }
  const inline = trimmed.slice(closer + TERM_CLOSER.length).trim();
  return {
    term: trimmed.slice(TERM_OPENER.length, closer).trim(),
    parts: inline === "" ? [] : [inline],
  };
}

// Feeds one line to the parser, returning the draft still in progress.
function consumeLine(
  entries: GlossaryEntry[],
  draft: DraftEntry | null,
  line: string,
): DraftEntry | null {
  const trimmed = line.trim();
  const opened = parseTermLine(trimmed);
  if (opened !== null) {
    finishDraft(entries, draft);
    return opened;
  }
  if (draft === null) {
    return null;
  }
  if (TERMINATOR_PATTERN.test(trimmed)) {
    finishDraft(entries, draft);
    return null;
  }
  draft.parts.push(trimmed);
  return draft;
}

// Returns the heading text of a `##`/`###` line, or null for any other line.
function headingText(trimmed: string): string | null {
  const match = HEADING_PATTERN.exec(trimmed);
  return match?.[1]?.trim() ?? null;
}

// The first non-blank line among `rest`, trimmed, or "" when there is none.
function nextContent(rest: string[]): string {
  for (const line of rest) {
    const trimmed = line.trim();
    if (trimmed !== "") {
      return trimmed;
    }
  }
  return "";
}

// True when a `##`/`###` heading text is a term rather than a title/group/structural line.
function isTermHeading(heading: string, follower: string): boolean {
  if (STRUCTURAL_HEADINGS.has(heading.toLowerCase())) {
    return false;
  }
  return !follower.startsWith(TERM_OPENER);
}

// Collects a heading-style definition from `rest`, stopping at the next heading or `_Avoid_` line.
function readHeadingBody(rest: string[]): string {
  const parts: string[] = [];
  for (const line of rest) {
    const trimmed = line.trim();
    if (headingText(trimmed) !== null || trimmed.startsWith(AVOID_OPENER)) {
      break;
    }
    if (trimmed !== "") {
      parts.push(trimmed);
    }
  }
  return parts.join(" ").trim();
}

// Emits a heading-style term when the heading is a term with a non-empty body.
function consumeHeading(opts: { entries: GlossaryEntry[]; rest: string[]; heading: string }): void {
  const { entries, rest, heading } = opts;
  if (!isTermHeading(heading, nextContent(rest))) {
    return;
  }
  const definition = readHeadingBody(rest);
  if (definition !== "") {
    entries.push({ term: heading, definition });
  }
}

/**
 * Parses glossary markdown into term/definition entries.
 *
 * Accepts both the `**Term**:` bold style and the `##`/`###` heading style
 * (see `skills/pi-teacher/GLOSSARY-FORMAT.md`). A bold term's definition is
 * the following line(s) until a blank line, heading, or `_Avoid_` alias line.
 * A `##`/`###` heading is a term when its body follows, except that the single
 * `#` title, a `## Group` heading immediately preceding a bold term, and the
 * structural headings (Glossary, Terms, Table of Contents) are skipped; its
 * definition runs until the next heading or `_Avoid_` line. Multi-line
 * definitions are joined with spaces and `_Avoid_` aliases excluded. Parsing
 * is tolerant: empty input, missing sections, and terms without definitions
 * simply yield fewer entries.
 *
 * @param markdown - Raw contents of `learning/GLOSSARY.md`.
 *
 * @returns Every well-formed entry, in document order.
 *
 * @example
 * A "**Closure**:" line followed by its definition line yields one entry for "Closure".
 */
export function parseGlossary(markdown: string): GlossaryEntry[] {
  const entries: GlossaryEntry[] = [];
  const lines = markdown.split("\n");
  let draft: DraftEntry | null = null;
  for (const [index, line] of lines.entries()) {
    const heading = headingText(line.trim());
    if (draft === null && heading !== null) {
      consumeHeading({ entries, rest: lines.slice(index + 1), heading });
      continue;
    }
    draft = consumeLine(entries, draft, line);
  }
  finishDraft(entries, draft);
  return entries;
}

/**
 * Converts a glossary term into a lowercase kebab-case slug.
 *
 * @param term - The term as written in the glossary.
 *
 * @returns The slug: punctuation runs collapse to single hyphens.
 *
 * @example
 * slugifyTerm("RPE (Rate of Perceived Exertion)") returns `"rpe-rate-of-perceived-exertion"`.
 */
export function slugifyTerm(term: string): string {
  return term
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Builds a fresh "Define:" card from a glossary entry.
 *
 * @param entry - The parsed glossary entry.
 * @param now - The current time; the card is due immediately.
 *
 * @returns A glossary-kind card anchored to `learning/GLOSSARY.md`.
 *
 * @example
 * For the term "Hypertrophy" the card id is `glossary:hypertrophy`.
 */
export function glossaryCard(entry: GlossaryEntry, now: Date): Card {
  return {
    id: `glossary:${slugifyTerm(entry.term)}`,
    kind: "glossary",
    front: `Define: ${entry.term}`,
    back: entry.definition,
    source: { file: GLOSSARY_FILE, anchor: entry.term },
    state: newCardState(now),
  };
}

/**
 * Builds cards for glossary entries the deck does not yet contain.
 *
 * @param opts - The deck to check against, the parsed entries, and the current time.
 *
 * @returns New cards for every entry whose id is absent from the deck.
 *
 * @example
 * With an empty deck, every parsed entry yields one new card.
 */
export function missingGlossaryCards(opts: {
  deck: Deck;
  entries: GlossaryEntry[];
  now: Date;
}): Card[] {
  const { deck, entries, now } = opts;
  const known = new Set(deck.cards.map((card) => card.id));
  return entries.map((entry) => glossaryCard(entry, now)).filter((card) => !known.has(card.id));
}

/**
 * Derives the deck card id for a learning-record filename.
 *
 * @param recordName - A filename such as `0001-recursion.md`.
 *
 * @returns The id `record:<NNNN>`, or null when the name is not `NNNN-slug.md`.
 *
 * @example
 * recordCardId("0001-recursion.md") returns `"record:0001"`.
 */
export function recordCardId(recordName: string): string | null {
  const match = RECORD_NAME_PATTERN.exec(recordName);
  const number = match?.[1];
  return number === undefined ? null : `record:${number}`;
}

/**
 * Lists learning-record filenames that have no card in the deck yet.
 *
 * Filenames that do not match the `NNNN-slug.md` pattern are ignored.
 *
 * @param opts - The deck to check against and the record filenames found on disk.
 *
 * @returns The filenames whose `record:<NNNN>` id is absent from the deck.
 *
 * @example
 * With an empty deck, every well-formed record filename is returned.
 */
export function unharvestedRecords(opts: { deck: Deck; recordNames: string[] }): string[] {
  const { deck, recordNames } = opts;
  const known = new Set(deck.cards.map((card) => card.id));
  return recordNames.filter((name) => {
    const id = recordCardId(name);
    return id !== null && !known.has(id);
  });
}
