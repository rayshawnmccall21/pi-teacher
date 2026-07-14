/**
 * Persistent formative-assessment and calibration ledger for pi-teacher.
 *
 * Pure functions over the `.pi-teacher/evidence.json` file: parsing and
 * serializing the ledger, appending entries, aggregating per-topic evidence,
 * rendering a compact digest for system-prompt injection, and measuring
 * confidence calibration (Brier score and per-confidence bins). All I/O and
 * clocks stay in the extension layer; timestamps arrive as ISO strings.
 *
 * @packageDocumentation
 */

/** One recorded assessment event in the ledger. */
export interface EvidenceEntry {
  /** Topic slug the evidence belongs to. */
  topic: string;
  /** Assessment format that produced the evidence. */
  kind: "quiz" | "recall" | "teach-back" | "kata" | "check";
  /** Whether the learner's response was correct. */
  correct: boolean;
  /** Confidence (1–5) stated before seeing the answer. */
  confidence?: number;
  /** ISO 8601 timestamp of the event. */
  at: string;
  /** Optional free-form annotation. */
  note?: string;
}

/** The on-disk shape of `.pi-teacher/evidence.json`. */
export interface EvidenceFile {
  /** Ledger format version; currently always 1. */
  version: 1;
  /** Recorded events, oldest first. */
  entries: EvidenceEntry[];
}

/** Aggregated evidence for one topic. */
export interface TopicEvidence {
  /** Topic slug. */
  topic: string;
  /** Number of recorded events. */
  total: number;
  /** Number of correct events. */
  correct: number;
  /** Fraction correct in [0,1]. */
  rate: number;
  /** ISO timestamp of the most recent event. */
  lastAt: string;
}

/** One calibration bin: how often a stated confidence level was right. */
export interface CalibrationBin {
  /** The stated confidence level (1–5). */
  confidence: number;
  /** Number of events stated at this confidence. */
  total: number;
  /** Fraction of those events that were correct. */
  hitRate: number;
}

/** Every kind an {@link EvidenceEntry} may carry. */
const EVIDENCE_KINDS: readonly string[] = ["quiz", "recall", "teach-back", "kata", "check"];

/** Default number of digest lines (header included). */
const DEFAULT_DIGEST_LINES = 8;

/** Indentation width for the serialized ledger. */
const JSON_INDENT = 2;

/** Top of the 1–5 confidence scale; also the probability divisor. */
const CONFIDENCE_SCALE = 5;

/** Calibration gap (in probability) tolerated before flagging. */
const CALIBRATION_TOLERANCE = 0.1;

/** Multiplier to render a [0,1] fraction as a percentage. */
const PERCENT = 100;

/** Character length of the date part of an ISO timestamp. */
const ISO_DATE_LENGTH = 10;

/**
 * Creates a fresh, empty evidence ledger.
 *
 * @returns A version-1 file with no entries.
 *
 * @example
 * emptyEvidence() returns `{ version: 1, entries: [] }`.
 */
export function emptyEvidence(): EvidenceFile {
  return { version: 1, entries: [] };
}

/**
 * Attempts to parse a string as JSON, signalling failure with `undefined`.
 *
 * @param text - Candidate JSON text.
 *
 * @returns The parsed value, or `undefined` when the text is not valid JSON.
 *
 * @example
 * tryParseJson("[]") returns an empty array; tryParseJson("[") returns `undefined`.
 */
function tryParseJson(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return undefined;
  }
}

/**
 * Extracts and parses the first complete `{...}` JSON object in raw text.
 *
 * Starting at the first `{`, each closing brace is tried as the object end
 * until one yields valid JSON, so surrounding prose and braces inside string
 * values do not break extraction.
 *
 * @param raw - Raw text possibly wrapping a JSON object.
 *
 * @returns The parsed value, or `null` when no complete object exists.
 *
 * @example
 * `extractFirstJsonValue('x {"version":1} y')` returns `{ version: 1 }`.
 */
function extractFirstJsonValue(raw: string): unknown {
  const start = raw.indexOf("{");
  if (start === -1) {
    return null;
  }
  for (let end = start + 1; end <= raw.length; end += 1) {
    if (raw[end - 1] !== "}") {
      continue;
    }
    const parsed = tryParseJson(raw.slice(start, end));
    if (parsed !== undefined) {
      return parsed;
    }
  }
  return null;
}

/**
 * Type guard: is the value a plain (non-array) object?
 *
 * @param value - Unknown value to test.
 *
 * @returns `true` when the value can be indexed by string keys.
 *
 * @example
 * `isRecord({})` returns `true`; `isRecord(null)` returns `false`.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Checks the required fields of a candidate evidence entry.
 *
 * @param value - Candidate object.
 *
 * @returns `true` when topic, kind, correct, and at are all well-typed.
 *
 * @example
 * `hasCoreFields({ topic: "t", kind: "quiz", correct: true, at: "2026-01-01" })` returns `true`.
 */
function hasCoreFields(value: Record<string, unknown>): boolean {
  return (
    typeof value["topic"] === "string" &&
    typeof value["kind"] === "string" &&
    EVIDENCE_KINDS.includes(value["kind"]) &&
    typeof value["correct"] === "boolean" &&
    typeof value["at"] === "string"
  );
}

/**
 * Checks the optional fields of a candidate evidence entry.
 *
 * @param value - Candidate object.
 *
 * @returns `true` when confidence and note are absent or well-typed.
 *
 * @example
 * `hasValidOptionals({ confidence: "high" })` returns `false`.
 */
function hasValidOptionals(value: Record<string, unknown>): boolean {
  const confidenceOk = value["confidence"] === undefined || typeof value["confidence"] === "number";
  const noteOk = value["note"] === undefined || typeof value["note"] === "string";
  return confidenceOk && noteOk;
}

/**
 * Type guard: is the value a well-formed {@link EvidenceEntry}?
 *
 * @param value - Unknown value to test.
 *
 * @returns `true` when the value carries every required field, well-typed.
 *
 * @example
 * `isEvidenceEntry({ topic: "t", kind: "quiz", correct: true, at: "2026-01-01" })` returns `true`.
 */
function isEvidenceEntry(value: unknown): value is EvidenceEntry {
  return isRecord(value) && hasCoreFields(value) && hasValidOptionals(value);
}

/**
 * Parses ledger text into an {@link EvidenceFile}, dropping what is broken.
 *
 * Tolerant like the quiz-grade parser: the first `{...}` JSON object in the
 * text is extracted, malformed entries are dropped individually, and any
 * unusable input degrades to an empty ledger rather than throwing.
 *
 * @param json - Raw ledger text, usually the file contents.
 *
 * @returns The parsed ledger, empty when nothing usable was found.
 *
 * @example
 * parseEvidence("not json") returns `{ version: 1, entries: [] }`.
 */
export function parseEvidence(json: string): EvidenceFile {
  const value = extractFirstJsonValue(json);
  if (!isRecord(value) || !Array.isArray(value["entries"])) {
    return emptyEvidence();
  }
  const candidates: unknown[] = value["entries"];
  return { version: 1, entries: candidates.filter(isEvidenceEntry) };
}

/**
 * Serializes a ledger to the on-disk format.
 *
 * @param file - The ledger to serialize.
 *
 * @returns Two-space-indented JSON terminated by a newline.
 *
 * @example
 * serializeEvidence(emptyEvidence()) returns the empty ledger JSON ending in `"\n"`.
 */
export function serializeEvidence(file: EvidenceFile): string {
  return `${JSON.stringify(file, null, JSON_INDENT)}\n`;
}

/**
 * Appends an entry to the ledger without mutating the original.
 *
 * @param file - The current ledger.
 * @param entry - The event to record.
 *
 * @returns A new ledger containing the appended entry.
 *
 * @example
 * addEvidence(emptyEvidence(), entry) returns a ledger with one entry.
 */
export function addEvidence(file: EvidenceFile, entry: EvidenceEntry): EvidenceFile {
  return { version: file.version, entries: [...file.entries, entry] };
}

/**
 * Aggregates entries into per-topic evidence summaries.
 *
 * @param entries - Ledger entries in any order.
 *
 * @returns One {@link TopicEvidence} per topic, in first-seen order.
 *
 * @example
 * topicSummaries of three closures entries with two correct yields rate `2 / 3`.
 */
export function topicSummaries(entries: EvidenceEntry[]): TopicEvidence[] {
  const byTopic = new Map<string, { total: number; correct: number; lastAt: string }>();
  for (const entry of entries) {
    const current = byTopic.get(entry.topic) ?? { total: 0, correct: 0, lastAt: entry.at };
    current.total += 1;
    if (entry.correct) {
      current.correct += 1;
    }
    if (entry.at > current.lastAt) {
      current.lastAt = entry.at;
    }
    byTopic.set(entry.topic, current);
  }
  return [...byTopic.entries()].map(([topic, sums]) => ({
    topic,
    total: sums.total,
    correct: sums.correct,
    rate: sums.correct / sums.total,
    lastAt: sums.lastAt,
  }));
}

/**
 * Orders topic summaries weakest first.
 *
 * @param summaries - Per-topic summaries to order.
 *
 * @returns A new array sorted by ascending rate, ties by fewer total attempts.
 *
 * @example
 * weakestFirst puts a 1/2 topic before a 2/4 topic before a 3/4 topic.
 */
export function weakestFirst(summaries: TopicEvidence[]): TopicEvidence[] {
  return [...summaries].sort((a, b) => (a.rate === b.rate ? a.total - b.total : a.rate - b.rate));
}

/**
 * Renders compact ledger lines for system-prompt injection.
 *
 * The first line is the header `Evidence ledger (.pi-teacher/evidence.json):`
 * followed by one line per topic, weakest first, such as
 * `closures: 3/4 correct, last 2026-07-12`. The whole digest (header
 * included) is capped at `maxLines` (default 8); no entries yields no lines.
 *
 * @param opts - The ledger entries and an optional line cap.
 *
 * @returns The digest lines, or an empty array for an empty ledger.
 *
 * @example
 * `evidenceDigest({ entries })` returns the header plus per-topic evidence lines.
 */
export function evidenceDigest(opts: { entries: EvidenceEntry[]; maxLines?: number }): string[] {
  if (opts.entries.length === 0) {
    return [];
  }
  const maxLines = opts.maxLines ?? DEFAULT_DIGEST_LINES;
  const topicLines = weakestFirst(topicSummaries(opts.entries))
    .slice(0, Math.max(maxLines - 1, 0))
    .map(
      (topicEvidence) =>
        `${topicEvidence.topic}: ${String(topicEvidence.correct)}/${String(topicEvidence.total)} correct, last ${topicEvidence.lastAt.slice(0, ISO_DATE_LENGTH)}`,
    );
  return ["Evidence ledger (.pi-teacher/evidence.json):", ...topicLines];
}

/**
 * Maps a stated 1–5 confidence to an implied probability of being correct.
 *
 * The scale is linear (`confidence / 5`), so 1 maps to 0.2 and 5 maps to 1.0;
 * out-of-range confidence is clamped onto the scale first.
 *
 * @param confidence - Stated confidence, nominally 1–5.
 *
 * @returns Implied probability in [0.2, 1.0].
 *
 * @example
 * confidenceToProbability(4) returns `0.8`.
 */
export function confidenceToProbability(confidence: number): number {
  return Math.min(Math.max(confidence, 1), CONFIDENCE_SCALE) / CONFIDENCE_SCALE;
}

/**
 * Computes the Brier score of the learner's confidence statements.
 *
 * For every entry carrying a confidence, the squared gap between the implied
 * probability and the actual outcome (1 for correct, 0 for wrong) is
 * averaged; lower is better calibrated, 0 is perfect.
 *
 * @param entries - Ledger entries; ones without confidence are ignored.
 *
 * @returns The mean squared error, or `null` when no entry has confidence.
 *
 * @example
 * brierScore of one correct entry at confidence 5 returns `0`.
 */
export function brierScore(entries: EvidenceEntry[]): number | null {
  const gaps = entries.flatMap((entry) =>
    entry.confidence === undefined
      ? []
      : [confidenceToProbability(entry.confidence) - (entry.correct ? 1 : 0)],
  );
  if (gaps.length === 0) {
    return null;
  }
  return gaps.reduce((sum, gap) => sum + gap * gap, 0) / gaps.length;
}

/**
 * Buckets entries by stated confidence and measures each bucket's hit rate.
 *
 * @param entries - Ledger entries; ones without confidence are ignored.
 *
 * @returns One {@link CalibrationBin} per stated confidence, ascending.
 *
 * @example
 * calibrationBins of two confidence-5 entries (one correct) yields hit rate `0.5`.
 */
export function calibrationBins(entries: EvidenceEntry[]): CalibrationBin[] {
  const byConfidence = new Map<number, { total: number; correct: number }>();
  for (const entry of entries) {
    if (entry.confidence === undefined) {
      continue;
    }
    const current = byConfidence.get(entry.confidence) ?? { total: 0, correct: 0 };
    current.total += 1;
    if (entry.correct) {
      current.correct += 1;
    }
    byConfidence.set(entry.confidence, current);
  }
  return [...byConfidence.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([confidence, sums]) => ({
      confidence,
      total: sums.total,
      hitRate: sums.correct / sums.total,
    }));
}

/**
 * Chooses the calibration marker for one bin.
 *
 * @param gap - Hit rate minus implied probability.
 *
 * @returns `▲` when underconfident, `▼` when overconfident, `✓` within 10 points.
 *
 * @example
 * calibrationMarker(-0.29) returns `"overconfident ▼"`.
 */
function calibrationMarker(gap: number): string {
  if (Math.abs(gap) <= CALIBRATION_TOLERANCE) {
    return "calibrated ✓";
  }
  return gap > 0 ? "underconfident ▲" : "overconfident ▼";
}

/**
 * Renders calibration bins as human-readable report lines.
 *
 * Each bin's hit rate is compared with the probability its confidence
 * implies: more than 10 points under is overconfident (`▼`), more than 10
 * points over is underconfident (`▲`), and anything within 10 points is
 * calibrated (`✓`).
 *
 * @param bins - Bins from {@link calibrationBins}.
 *
 * @returns One line per bin, e.g. `confidence 5: 71% correct over 7 — overconfident ▼`.
 *
 * @example
 * `calibrationLines([{ confidence: 5, total: 7, hitRate: 5 / 7 }])` flags overconfidence.
 */
export function calibrationLines(bins: CalibrationBin[]): string[] {
  return bins.map((bin) => {
    const marker = calibrationMarker(bin.hitRate - confidenceToProbability(bin.confidence));
    const rate = String(Math.round(bin.hitRate * PERCENT));
    return `confidence ${String(bin.confidence)}: ${rate}% correct over ${String(bin.total)} — ${marker}`;
  });
}
