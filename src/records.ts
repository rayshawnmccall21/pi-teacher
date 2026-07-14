/**
 * Learning-record and lesson artifact helpers for pi-teacher.
 *
 * Implements the naming scheme (`NNNN-slug.ext`) shared by lessons and
 * learning records, plus rendering and validation of learning records per
 * `skills/pi-teacher/LEARNING-RECORD-FORMAT.md`: a title heading, a 1–3
 * sentence body, and an optional Evidence section.
 *
 * @packageDocumentation
 */

/** Maximum slug length in characters. */
const SLUG_MAX_LENGTH = 60;

/** Width of the zero-padded sequence prefix on artifact filenames. */
const SEQUENCE_WIDTH = 4;

/** Maximum number of sentences a learning-record body may hold. */
const MAX_BODY_SENTENCES = 3;

/** Matches a leading zero-padded 4-digit sequence prefix like `0001-`. */
const SEQUENCE_PREFIX = /^\d{4}-/;

/**
 * Converts free text into a kebab-case slug for artifact filenames.
 *
 * Lowercases, collapses every non-alphanumeric run into a single dash, trims
 * leading/trailing dashes, and caps the result at 60 characters (never ending
 * on a dash).
 *
 * @param text - Free text such as a lesson or record title.
 *
 * @returns The kebab-case slug, possibly empty for symbol-only input.
 *
 * @example
 * slugify("Hello, World!") returns `"hello-world"`.
 */
export function slugify(text: string): string {
  const dashed = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return dashed.slice(0, SLUG_MAX_LENGTH).replace(/-+$/, "");
}

/** Options for {@link nextArtifactName}. */
export interface NextArtifactNameOptions {
  /** Filenames already present in the target directory. */
  existing: string[];
  /** Kebab-case slug for the new artifact. */
  slug: string;
  /** File extension without the dot, e.g. "md" or "html". */
  extension: string;
}

/**
 * Computes the next sequentially numbered artifact filename.
 *
 * Scans the existing filenames for leading zero-padded 4-digit `NNNN-`
 * prefixes and returns `"<NNNN+1>-<slug>.<extension>"`, starting at "0001"
 * when nothing numbered exists. Used for both learning records (`.md`) and
 * lessons (`.html`).
 *
 * @param opts - The existing filenames, slug, and extension to combine.
 *
 * @returns The next filename in the sequence.
 *
 * @example
 * Given existing `["0002-a.md"]`, slug `"b"`, and extension `"md"`, the
 * result is `"0003-b.md"`.
 */
export function nextArtifactName(opts: NextArtifactNameOptions): string {
  let highest = 0;
  for (const name of opts.existing) {
    const value = SEQUENCE_PREFIX.test(name) ? Number(name.slice(0, SEQUENCE_WIDTH)) : 0;
    if (value > highest) {
      highest = value;
    }
  }
  const next = String(highest + 1).padStart(SEQUENCE_WIDTH, "0");
  return `${next}-${opts.slug}.${opts.extension}`;
}

/** Input for rendering one learning record. */
export interface LearningRecordInput {
  /** Short title of what was learned or established. */
  title: string;
  /** The 1–3 sentence body: what was learned and why it matters, in the learner's own words when possible. */
  insight: string;
  /** How the understanding was demonstrated; rendered as an Evidence section when provided. */
  evidence?: string;
}

/**
 * Renders a learning record as markdown per LEARNING-RECORD-FORMAT.md.
 *
 * Produces the minimal template — a `#` title heading followed by the 1–3
 * sentence body — and appends an `## Evidence` section only when non-empty
 * evidence is provided.
 *
 * @param input - The title, insight, and optional evidence to render.
 *
 * @returns The record markdown, ending with a newline.
 *
 * @example
 * For title `"T"` and insight `"I."`, the markdown is a `# T` heading, a
 * blank line, and the insight paragraph.
 */
export function renderRecord(input: LearningRecordInput): string {
  const lines = [`# ${input.title}`, "", input.insight];
  if (input.evidence !== undefined && input.evidence.length > 0) {
    lines.push("", "## Evidence", "", input.evidence);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Collects the record body: the lines after the title heading, up to the
 * first optional `##` section.
 *
 * @param lines - The record split into lines.
 * @param titleIndex - Index of the title heading, or -1 when absent.
 *
 * @returns The body text joined into one trimmed string.
 *
 * @example
 * extractBody(["# T", "", "I."], 0) returns `"I."`.
 */
function extractBody(lines: string[], titleIndex: number): string {
  const collected: string[] = [];
  for (const line of lines.slice(titleIndex + 1)) {
    if (line.startsWith("## ")) {
      break;
    }
    collected.push(line);
  }
  return collected.join(" ").trim();
}

/**
 * Counts sentences with a simple terminator heuristic.
 *
 * @param text - Body text to count.
 *
 * @returns The number of non-empty chunks split on `.`, `!`, or `?`.
 *
 * @example
 * countSentences("One. Two!") returns `2`.
 */
function countSentences(text: string): number {
  return text.split(/[.!?]+/).filter((part) => part.trim().length > 0).length;
}

/**
 * Validates learning-record markdown against LEARNING-RECORD-FORMAT.md.
 *
 * Checks for a `#` title heading, a non-empty body, and a body of at most
 * three sentences (split on `.`, `!`, `?`). Optional `##` sections such as
 * Evidence are excluded from the body.
 *
 * @param markdown - The record markdown to validate.
 *
 * @returns A list of problems; an empty list means the record is valid.
 *
 * @example
 * A record with a `# Title` heading and a one-sentence body returns `[]`.
 */
export function validateRecord(markdown: string): string[] {
  const problems: string[] = [];
  const lines = markdown.split("\n");
  const titleIndex = lines.findIndex((line) => /^# .+/.test(line));
  if (titleIndex === -1) {
    problems.push('Missing title heading: start the record with a "# {short title}" line.');
  }
  const body = extractBody(lines, titleIndex);
  if (body.length === 0) {
    problems.push("Empty body: add 1-3 sentences on what was learned and why it matters.");
  } else if (countSentences(body) > MAX_BODY_SENTENCES) {
    problems.push(
      `Body is over ${String(MAX_BODY_SENTENCES)} sentences: compress to the decision-grade insight.`,
    );
  }
  return problems;
}
