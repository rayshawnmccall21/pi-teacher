import { describe, expect, it } from "vitest";
import {
  glossaryCard,
  missingGlossaryCards,
  parseGlossary,
  recordCardId,
  slugifyTerm,
  unharvestedRecords,
} from "../src/harvest.js";
import { addCard, emptyDeck, type Deck } from "../src/scheduler.js";

const NOW = new Date("2026-07-13T12:00:00.000Z");

const SAMPLE_GLOSSARY = [
  "# Hypertrophy Glossary",
  "",
  "Language for the muscle-growth teaching workspace.",
  "",
  "## Terms",
  "",
  "**Hypertrophy**:",
  "Muscle growth driven by mechanical tension and metabolic stress over repeated training sessions.",
  "_Avoid_: Bulking, getting big",
  "",
  "**Progressive overload**:",
  "Systematically increasing the demand on a muscle over time — via load, volume, or intensity.",
  "_Avoid_: Pushing harder, levelling up",
  "",
  "**RPE (Rate of Perceived Exertion)**:",
  "A 1–10 self-rating of how hard a set felt, where 10 is failure and 8 means two reps left in",
  "the tank.",
  "_Avoid_: Effort score, intensity rating",
  "",
].join("\n");

describe("parseGlossary", () => {
  it("parses every term and definition from the canonical format", () => {
    const entries = parseGlossary(SAMPLE_GLOSSARY);
    expect(entries.map((entry) => entry.term)).toEqual([
      "Hypertrophy",
      "Progressive overload",
      "RPE (Rate of Perceived Exertion)",
    ]);
    expect(entries[0]?.definition).toBe(
      "Muscle growth driven by mechanical tension and metabolic stress over repeated training sessions.",
    );
  });

  it("joins multi-line definitions with spaces", () => {
    const entries = parseGlossary(SAMPLE_GLOSSARY);
    expect(entries[2]?.definition).toBe(
      "A 1–10 self-rating of how hard a set felt, where 10 is failure and 8 means two reps left in the tank.",
    );
  });

  it("excludes Avoid alias lines from definitions", () => {
    const entries = parseGlossary(SAMPLE_GLOSSARY);
    for (const entry of entries) {
      expect(entry.definition).not.toContain("Avoid");
    }
  });

  it("returns no entries for empty markdown", () => {
    expect(parseGlossary("")).toEqual([]);
  });

  it("returns no entries when the Terms section is missing", () => {
    expect(parseGlossary("# Topic Glossary\n\nJust a description, no terms yet.\n")).toEqual([]);
  });

  it("accepts a definition on the same line as the term", () => {
    const entries = parseGlossary("**Closure**: A function bundled with its lexical scope.");
    expect(entries).toEqual([
      { term: "Closure", definition: "A function bundled with its lexical scope." },
    ]);
  });

  it("drops terms that have no definition", () => {
    const entries = parseGlossary("**Orphan**:\n\n**Kept**:\nHas a definition.\n");
    expect(entries).toEqual([{ term: "Kept", definition: "Has a definition." }]);
  });

  it("ignores bold lines that are not term definitions", () => {
    expect(parseGlossary("**Just bold emphasis** with no colon\n")).toEqual([]);
    expect(parseGlossary("****:\nDefinition of an empty term.\n")).toEqual([]);
  });

  it("tolerates subheading clusters between terms", () => {
    const markdown = [
      "## Anatomy",
      "",
      "**Fascia**:",
      "Connective tissue sheathing muscles.",
      "",
      "## Programming",
      "",
      "**Mesocycle**:",
      "A multi-week training block with one goal.",
    ].join("\n");
    expect(parseGlossary(markdown).map((entry) => entry.term)).toEqual(["Fascia", "Mesocycle"]);
  });

  it("parses a pure heading-style glossary", () => {
    const markdown = [
      "# Glossary",
      "",
      "## Authoritative nameserver",
      "",
      "The source of truth for a domain's DNS records. Root and TLD nameservers point resolvers toward it.",
      "",
      "## Recursive resolver",
      "",
      "The DNS service that takes your question, follows the chain of referrals, caches the result, and returns an answer.",
      "",
    ].join("\n");
    expect(parseGlossary(markdown)).toEqual([
      {
        term: "Authoritative nameserver",
        definition:
          "The source of truth for a domain's DNS records. Root and TLD nameservers point resolvers toward it.",
      },
      {
        term: "Recursive resolver",
        definition:
          "The DNS service that takes your question, follows the chain of referrals, caches the result, and returns an answer.",
      },
    ]);
  });

  it("parses a mixed bold-and-heading document in document order", () => {
    const markdown = [
      "# DNS Glossary",
      "",
      "**TTL**:",
      "How long a resolver may cache a record before re-asking.",
      "",
      "## Zone",
      "",
      "A contiguous portion of the DNS namespace under one administrative authority.",
    ].join("\n");
    expect(parseGlossary(markdown).map((entry) => entry.term)).toEqual(["TTL", "Zone"]);
  });

  it("skips a group heading that precedes a bold term but keeps the bold term", () => {
    const markdown = ["## Anatomy", "**Fascia**:", "Connective tissue sheathing muscles."].join(
      "\n",
    );
    expect(parseGlossary(markdown)).toEqual([
      { term: "Fascia", definition: "Connective tissue sheathing muscles." },
    ]);
  });

  it("parses ### level headings as terms", () => {
    const markdown = ["### Stub resolver", "", "The client-side resolver in your OS."].join("\n");
    expect(parseGlossary(markdown)).toEqual([
      { term: "Stub resolver", definition: "The client-side resolver in your OS." },
    ]);
  });

  it("ignores structural headings named Glossary, Terms, or Table of Contents", () => {
    const markdown = [
      "## Glossary",
      "",
      "Should be ignored.",
      "",
      "## Terms",
      "",
      "Also ignored.",
      "",
      "### Table of Contents",
      "",
      "Ignored too.",
      "",
      "## Anycast",
      "",
      "Routing one address to the nearest of many servers.",
    ].join("\n");
    expect(parseGlossary(markdown)).toEqual([
      { term: "Anycast", definition: "Routing one address to the nearest of many servers." },
    ]);
  });

  it("excludes an Avoid line under a heading-style term", () => {
    const markdown = [
      "## Recursive resolver",
      "",
      "The DNS service that follows referrals and caches answers.",
      "_Avoid_: DNS server, name server",
    ].join("\n");
    expect(parseGlossary(markdown)).toEqual([
      {
        term: "Recursive resolver",
        definition: "The DNS service that follows referrals and caches answers.",
      },
    ]);
  });

  it("joins a multi-paragraph heading-style definition with spaces", () => {
    const markdown = [
      "## Split horizon",
      "",
      "Serving different records to internal and external clients.",
      "",
      "Often used so private hostnames never leak publicly.",
      "",
      "## Next",
      "",
      "A definition.",
    ].join("\n");
    expect(parseGlossary(markdown)[0]).toEqual({
      term: "Split horizon",
      definition:
        "Serving different records to internal and external clients. Often used so private hostnames never leak publicly.",
    });
  });

  it("ignores a trailing heading with no definition body", () => {
    const markdown = [
      "## Zone",
      "",
      "A slice of the namespace under one authority.",
      "",
      "## Trailing",
      "",
    ].join("\n");
    expect(parseGlossary(markdown)).toEqual([
      { term: "Zone", definition: "A slice of the namespace under one authority." },
    ]);
  });

  it("never treats the single-hash title as a term", () => {
    const markdown = ["# Authoritative nameserver", "", "This is the document title body."].join(
      "\n",
    );
    expect(parseGlossary(markdown)).toEqual([]);
  });
});

describe("slugifyTerm", () => {
  it("lowercases and hyphenates words", () => {
    expect(slugifyTerm("Progressive overload")).toBe("progressive-overload");
  });

  it("collapses punctuation runs and trims edge hyphens", () => {
    expect(slugifyTerm("RPE (Rate of Perceived Exertion)")).toBe("rpe-rate-of-perceived-exertion");
    expect(slugifyTerm("  -- weird!! ")).toBe("weird");
  });
});

describe("glossaryCard", () => {
  it("builds a define card anchored to the glossary file", () => {
    const card = glossaryCard(
      { term: "Progressive overload", definition: "Raising demand over time." },
      NOW,
    );
    expect(card.id).toBe("glossary:progressive-overload");
    expect(card.kind).toBe("glossary");
    expect(card.front).toBe("Define: Progressive overload");
    expect(card.back).toBe("Raising demand over time.");
    expect(card.source).toEqual({ file: "learning/GLOSSARY.md", anchor: "Progressive overload" });
    expect(card.state.due).toBe(NOW.toISOString());
    expect(card.state.reps).toBe(0);
    expect(card.state.lastReview).toBeNull();
  });
});

describe("missingGlossaryCards", () => {
  it("creates cards only for entries with no matching card id", () => {
    const known = glossaryCard({ term: "Hypertrophy", definition: "Muscle growth." }, NOW);
    const deck = addCard({ deck: emptyDeck(), card: known });
    const entries = [
      { term: "Hypertrophy", definition: "Muscle growth." },
      { term: "Progressive overload", definition: "Raising demand over time." },
    ];
    const missing = missingGlossaryCards({ deck, entries, now: NOW });
    expect(missing.map((card) => card.id)).toEqual(["glossary:progressive-overload"]);
  });

  it("returns no cards when every entry is already in the deck", () => {
    const entry = { term: "Hypertrophy", definition: "Muscle growth." };
    const deck = addCard({ deck: emptyDeck(), card: glossaryCard(entry, NOW) });
    expect(missingGlossaryCards({ deck, entries: [entry], now: NOW })).toEqual([]);
  });
});

describe("unharvestedRecords", () => {
  it("returns record filenames that have no matching card", () => {
    const harvested = glossaryCard({ term: "seed", definition: "Seed card." }, NOW);
    const deck: Deck = {
      version: 1,
      cards: [{ ...harvested, id: "record:0001", kind: "record" }],
      reviewLog: [],
    };
    const names = ["0001-recursion.md", "0002-closures.md", "notes.md"];
    expect(unharvestedRecords({ deck, recordNames: names })).toEqual(["0002-closures.md"]);
  });

  it("returns nothing for an empty name list", () => {
    expect(unharvestedRecords({ deck: emptyDeck(), recordNames: [] })).toEqual([]);
  });
});

describe("recordCardId", () => {
  it("extracts the record number from a well-formed filename", () => {
    expect(recordCardId("0001-recursion.md")).toBe("record:0001");
    expect(recordCardId("0042-big-o-notation.md")).toBe("record:0042");
  });

  it("returns null for filenames without the NNNN- prefix", () => {
    expect(recordCardId("notes.md")).toBeNull();
    expect(recordCardId("12-short.md")).toBeNull();
    expect(recordCardId("00012-too-long.md")).toBeNull();
  });
});
