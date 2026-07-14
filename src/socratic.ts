/**
 * Enforced Socratic discipline plus generation-gate prompt builders.
 *
 * Pure string logic behind the `socratic-method` add-on skill: the hard
 * one-question contract for the tutor, a pre-send check that catches
 * lecture-shaped turns, the learner's `?why` / `?how` / `?what-if`
 * interrogatives, and the generation-effect texts (attempt-first checks and
 * prediction-before-run). The Pi-facing wiring lives in `extension.ts`.
 *
 * @packageDocumentation
 */

// Marker that opens and closes a code block; question marks inside are ignored.
const CODE_FENCE = "```";
// Most questions allowed in a single Socratic turn before it fails the check.
const MAX_QUESTIONS = 2;
// Longest turn (in characters) that is not considered a lecture.
const MAX_TURN_CHARS = 1200;

/**
 * Builds the hard system-prompt block enforcing Socratic discipline.
 *
 * The contract demands exactly one genuine question per turn (never answered
 * by the tutor), forbids lecturing, builds on the learner's last answer
 * (quoted verbatim when provided), probes the assumption behind any error,
 * and — once the learner constructs the insight — names it once and calls
 * capture_insight. A violation note, when provided, is prepended as a
 * correction.
 *
 * @param opts - The learner's last answer and an optional violation note
 * from a failed precheck.
 *
 * @returns The contract block to embed in the tutor's system prompt.
 *
 * @example
 * socraticContract with a violation note returns a block that opens with the
 * correction before restating the one-question rules.
 */
export function socraticContract(opts: { lastAnswer?: string; violationNote?: string }): string {
  const lines: string[] = [];
  if (opts.violationNote !== undefined && opts.violationNote !== "") {
    lines.push(`Correction: ${opts.violationNote}`);
  }
  lines.push(
    "Socratic contract — hard rules for this turn:",
    "- Ask exactly ONE genuine question. Do not answer it yourself.",
    "- No lecturing: no explanations beyond what the question needs.",
  );
  if (opts.lastAnswer !== undefined && opts.lastAnswer !== "") {
    lines.push(`- Build on the learner's last answer, quoted verbatim: "${opts.lastAnswer}"`);
  } else {
    lines.push("- Build on the learner's last answer.");
  }
  lines.push(
    "- If the learner's answer contains an error, probe the assumption behind it instead of correcting it outright.",
    "- When the learner constructs the insight, name it once and call capture_insight.",
  );
  return lines.join("\n");
}

/**
 * Counts question marks in a turn, ignoring those inside code fences.
 *
 * The text is split on the triple-backtick fence marker and only the
 * segments outside fences contribute to the count; an unclosed fence runs to
 * the end of the text.
 *
 * @param text - The candidate tutor turn.
 *
 * @returns How many question marks appear outside code fences.
 *
 * @example
 * A turn with one prose question and a fenced ternary expression counts 1.
 */
export function countQuestions(text: string): number {
  let count = 0;
  let inFence = false;
  for (const segment of text.split(CODE_FENCE)) {
    if (!inFence) {
      count += segment.split("?").length - 1;
    }
    inFence = !inFence;
  }
  return count;
}

/**
 * Checks a tutor turn against the Socratic discipline before it is sent.
 *
 * The turn fails with a corrective note when it asks no question, asks more
 * than two, or is long enough to be a lecture. Otherwise it passes.
 *
 * @param text - The candidate tutor turn.
 *
 * @returns Pass/fail, with a note describing the violation on failure.
 *
 * @example
 * precheckTurn("Recursion is neat.") fails because the turn asked no
 * question; a single-question turn passes.
 */
export function precheckTurn(text: string): { ok: boolean; note?: string } {
  const questions = countQuestions(text);
  if (questions === 0) {
    return { ok: false, note: "You asked no question. A Socratic turn must ask exactly one." };
  }
  if (questions > MAX_QUESTIONS) {
    return {
      ok: false,
      note: `You asked ${String(questions)} questions in one turn. Ask exactly one.`,
    };
  }
  if (text.length > MAX_TURN_CHARS) {
    return {
      ok: false,
      note: `Your turn was a lecture (${String(text.length)} characters, limit ${String(MAX_TURN_CHARS)}). Trim it and ask exactly one question.`,
    };
  }
  return { ok: true };
}

/** A learner-issued interrogative command such as "?why closures". */
export interface Interrogative {
  /** Which question form the learner used. */
  kind: "why" | "how" | "what-if";
  /** What the question is about; empty when the learner gave no topic. */
  topic: string;
}

/**
 * Parses a learner message into an {@link Interrogative} command.
 *
 * Only messages starting with "?why", "?how", or "?what-if"
 * (case-insensitive) match; the remainder, trimmed, becomes the topic and
 * may be empty.
 *
 * @param text - The raw learner message.
 *
 * @returns The parsed interrogative, or `null` when the message is not one.
 *
 * @example
 * parseInterrogative("?why closures") returns kind "why" with topic
 * "closures"; parseInterrogative("hello") returns `null`.
 */
export function parseInterrogative(text: string): Interrogative | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("?")) {
    return null;
  }
  const body = trimmed.slice(1);
  const spaceIndex = body.search(/\s/);
  const head = spaceIndex === -1 ? body : body.slice(0, spaceIndex);
  const kind = toKind(head.toLowerCase());
  if (kind === null) {
    return null;
  }
  return { kind, topic: spaceIndex === -1 ? "" : body.slice(spaceIndex).trim() };
}

function toKind(value: string): Interrogative["kind"] | null {
  if (value === "why" || value === "how" || value === "what-if") {
    return value;
  }
  return null;
}

/**
 * Builds the transformed user message for an interrogative command.
 *
 * The message presents the learner's question kind and topic (falling back
 * to "what you just did/said" when no topic was given) and puts the
 * learner's own attempted explanation first; a blank attempt becomes an
 * instruction to ask one narrowing Socratic question instead of explaining.
 * The tutor is told to respond contingently — confirm what is right, correct
 * what is wrong, fill only the gap, and end with one follow-up probe — per
 * the pi-teacher skill.
 *
 * @param opts - The parsed interrogative and the learner's attempt (may be
 * blank).
 *
 * @returns The transformed user message string.
 *
 * @example
 * For "?why closures" with a blank attempt, the message notes the learner
 * declined to guess and asks for one narrowing Socratic question.
 */
export function elaborationPrompt(opts: { interrogative: Interrogative; attempt: string }): string {
  const { interrogative, attempt } = opts;
  const topic = interrogative.topic === "" ? "what you just did/said" : interrogative.topic;
  const attemptText =
    attempt.trim() === ""
      ? "(the learner declined to guess — ask one narrowing Socratic question instead of explaining)"
      : `"${attempt}"`;
  return [
    `The learner asks ${interrogative.kind} about ${topic}.`,
    `Their own attempted explanation first: ${attemptText}`,
    "Respond contingently, per the pi-teacher skill: confirm what is right, correct what is wrong, fill only the gap, and end with one follow-up probe.",
  ].join("\n");
}

/**
 * Builds the tool-result text for teacher_check's generation gate.
 *
 * With a non-blank attempt the tutor is told to anchor the explanation to
 * it; when the learner passed (or gave a blank attempt) the tutor treats
 * them as a novice on the concept and teaches from first principles.
 *
 * @param opts - The concept being checked and the learner's optional
 * attempt.
 *
 * @returns The tool-result string handed back to the tutor.
 *
 * @example
 * checkReturnText for "monads" without an attempt says the learner passed
 * and to teach from first principles.
 */
export function checkReturnText(opts: { concept: string; attempt?: string }): string {
  const attempt = opts.attempt ?? "";
  if (attempt.trim() === "") {
    return `Learner passed on '${opts.concept}' — treat them as novice on it and teach from first principles.`;
  }
  return `Learner's attempt at '${opts.concept}' (captured before your explanation): "${attempt}". Anchor your explanation to this attempt: confirm what is right, correct what is wrong, fill only the gap.`;
}

/**
 * Builds the prediction-check block appended to a command's tool result.
 *
 * The block records what the learner predicted before the command ran and
 * instructs the tutor to open the next reply by comparing prediction with
 * outcome, asking the learner to explain any discrepancy before continuing.
 *
 * @param opts - The command that ran and the learner's prior prediction.
 *
 * @returns The prediction-check block to append to the tool result.
 *
 * @example
 * predictionText for command "npm test" and prediction "3 tests fail"
 * returns a prediction-check block quoting both.
 */
export function predictionText(opts: { command: string; prediction: string }): string {
  return `<prediction-check> Before running \`${opts.command}\` the learner predicted: "${opts.prediction}". Open your next reply by comparing the prediction with the actual outcome; if it was wrong, ask the learner to explain the discrepancy before continuing. </prediction-check>`;
}
