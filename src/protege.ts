/**
 * Learning-by-teaching engine ("Pip" the protege student).
 *
 * The learner consolidates a topic by teaching it to Pip, a curious novice
 * simulated on a side-channel LLM. This module is pure string and number
 * logic: prompt builders for the student, the misconception generator, and
 * the grader, plus tolerant JSON parsers and the mastery-gain arithmetic.
 * The Pi-facing wiring lives in `extension.ts`.
 *
 * @packageDocumentation
 */

import { levelRank, type DepthLevel } from "./index.js";

/** Maximum number of transcript turns before the teach-back session is graded. */
export const PROTEGE_MAX_TURNS = 6;

/** One utterance in a teach-back transcript. */
export interface ProtegeTurn {
  /** Who spoke: the human learner (teaching) or the simulated student. */
  speaker: "learner" | "student";
  /** What was said. */
  text: string;
}

/** Grade the side-channel grader assigns to the learner's teaching. */
export interface ProtegeGrade {
  /** Overall rubric score in [0,1]. */
  score: number;
  /** Process-level gaps in the learner's teaching (worst first). */
  gaps: string[];
  /** The single strongest moment of the learner's explanation. */
  bestMoment: string;
  /** Whether the learner caught the student's injected misconception. */
  misconceptionCaught: boolean;
  /** Whether the learner endorsed the injected misconception as correct. */
  misconceptionEndorsed: boolean;
}

/** Mastery-gain bonus fraction awarded when the learner catches the misconception. */
export const CAUGHT_BONUS = 0.1;

/** Fraction of the base gain the total is capped at when a misconception is endorsed. */
export const ENDORSED_CAP = 0.5;

// Base mastery gain for a perfect teach-back (matches one strong explanation).
const GAIN_BASE = 0.25;
// Scale for rounding gains to two decimals.
const TWO_DECIMALS = 100;
// Scale for rendering a [0,1] score as a whole percent.
const PERCENT = 100;
// Score at or above which the teach-back earns a learning record.
const RECORD_THRESHOLD = 0.8;
// Learner-turn index (0-based) at which apprentices receive the injected claim.
const APPRENTICE_INJECT_TURN = 3;
// Learner-turn index (0-based) at which practitioners and experts receive it.
const ADVANCED_INJECT_TURN = 2;

/**
 * Builds the system prompt for Pip, the curious novice the learner teaches.
 *
 * Pip asks the learner to explain the topic plainly, poses one naive
 * follow-up per turn grounded in the learner's last message, admits genuine
 * confusion where the explanation has gaps, and asks for a concrete example
 * when things get abstract. When `injectClaim` is provided, Pip is told to
 * confidently state that plausible-but-wrong conclusion as its own
 * understanding without revealing it is wrong.
 *
 * @param opts - The topic being taught and an optional wrong claim to inject.
 *
 * @returns The complete system prompt string for the student model.
 *
 * @example
 * buildStudentPrompt with topic "recursion" returns a prompt that names Pip,
 * limits replies to 3 sentences, and forbids lecturing.
 */
export function buildStudentPrompt(opts: { topic: string; injectClaim?: string }): string {
  const lines = [
    `You are Pip, a curious novice student. You just heard that the learner has been studying "${opts.topic}", and you are eager to understand it.`,
    "Open by asking the learner to explain it to you in plain words.",
    "Rules for every reply:",
    "- Ask exactly ONE naive follow-up question per turn, grounded in what the learner just said.",
    "- Where the learner's explanation has a gap or a leap, get genuinely confused and say so.",
    "- When the explanation gets abstract, ask for a concrete example.",
    "- Never lecture and never reveal any expertise of your own; you only know what the learner has taught you.",
    "- Keep every reply to at most 3 sentences.",
  ];
  if (opts.injectClaim !== undefined && opts.injectClaim !== "") {
    lines.push(
      `In this reply, confidently state the following plausible-but-wrong conclusion as your own understanding and ask if you got it right: '${opts.injectClaim}'. Do not reveal it is wrong.`,
    );
  }
  return lines.join("\n");
}

/**
 * Builds the side-channel prompt that generates a plausible misconception.
 *
 * @param topic - The topic the learner is teaching.
 *
 * @returns A prompt demanding one subtly wrong claim plus its precise
 * correction as strict JSON with `claim` and `correction` fields.
 *
 * @example
 * buildMisconceptionPrompt("closures") returns a prompt asking for one
 * subtly wrong novice claim about closures in strict JSON.
 */
export function buildMisconceptionPrompt(topic: string): string {
  return [
    `Produce exactly ONE subtly wrong but plausible claim a novice would form about "${topic}", plus the precise correction.`,
    "The claim must sound reasonable to a beginner yet be genuinely incorrect.",
    'Output strict JSON only, no prose: {"claim":"…","correction":"…"}',
  ].join("\n");
}

/**
 * Parses a misconception reply, tolerating prose around the JSON object.
 *
 * Extraction takes the substring from the first opening brace to the last
 * closing brace (falling back to the whole reply when no braces exist) and
 * requires string `claim` and `correction` fields.
 *
 * @param raw - Raw model output that should contain a JSON object.
 *
 * @returns The claim/correction pair, or `null` when extraction fails.
 *
 * @example
 * Given a reply wrapping the JSON object in pleasantries, the claim and
 * correction are still recovered; malformed input returns `null`.
 */
export function parseMisconception(raw: string): { claim: string; correction: string } | null {
  const parsed = extractJsonObject(raw);
  if (parsed === null) {
    return null;
  }
  const claim = parsed["claim"];
  const correction = parsed["correction"];
  if (typeof claim !== "string" || typeof correction !== "string") {
    return null;
  }
  return { claim, correction };
}

/**
 * Builds the grading system prompt for a finished teach-back transcript.
 *
 * The grader scores the LEARNER's teaching against a fixed rubric
 * (correctness 40%, completeness 25%, concrete example 20%, handling of the
 * student's confusion 15%), notes whether the student stated a misconception
 * and whether the learner caught versus endorsed it, and answers in strict
 * JSON. No praise; gaps must be process-level.
 *
 * @param opts - The topic taught and the full transcript to grade.
 *
 * @returns The grader system prompt including the formatted transcript.
 *
 * @example
 * For a two-turn transcript the prompt contains "LEARNER: …" and
 * "STUDENT: …" lines and the strict JSON output contract.
 */
export function buildGraderPrompt(opts: { topic: string; transcript: ProtegeTurn[] }): string {
  const transcript = opts.transcript
    .map((turn) => `${turn.speaker === "learner" ? "LEARNER" : "STUDENT"}: ${turn.text}`)
    .join("\n");
  return [
    `You grade how well the LEARNER taught "${opts.topic}" to a novice student. Score only the learner's teaching, never the student.`,
    "Rubric (weighted): correctness 40%, completeness 25%, concrete example 20%, handling of the student's confusion 15%.",
    "Note whether the student stated a misconception, and whether the learner caught it or endorsed it as correct.",
    "No praise. Gaps must be process-level observations about the teaching, not restatements of content.",
    'Output strict JSON only: {"score":0..1,"gaps":["…"],"bestMoment":"…","misconceptionCaught":bool,"misconceptionEndorsed":bool}',
    "Transcript:",
    transcript,
  ].join("\n");
}

/**
 * Parses a grader reply into a {@link ProtegeGrade}, tolerating prose.
 *
 * The score is clamped into [0,1]; missing booleans default to `false`,
 * missing gaps default to an empty list, and non-string gap entries are
 * dropped. A missing or non-numeric score fails the parse.
 *
 * @param raw - Raw grader output that should contain a JSON object.
 *
 * @returns The parsed grade, or `null` when no usable grade is present.
 *
 * @example
 * A reply whose JSON object only carries a score of 0.5 parses to a grade
 * with empty gaps and both misconception flags `false`.
 */
export function parseGrade(raw: string): ProtegeGrade | null {
  const parsed = extractJsonObject(raw);
  if (parsed === null) {
    return null;
  }
  const score = parsed["score"];
  if (typeof score !== "number") {
    return null;
  }
  const bestMoment = parsed["bestMoment"];
  return {
    score: clampUnit(score),
    gaps: readStringArray(parsed["gaps"]),
    bestMoment: typeof bestMoment === "string" ? bestMoment : "",
    misconceptionCaught: parsed["misconceptionCaught"] === true,
    misconceptionEndorsed: parsed["misconceptionEndorsed"] === true,
  };
}

/**
 * Converts a teach-back grade into a mastery gain for the session overlay.
 *
 * The gain is the 0.25 teach-back base scaled by the score, plus
 * {@link CAUGHT_BONUS} of the base when the learner caught the injected
 * misconception. When the learner endorsed the misconception the total is
 * capped at {@link ENDORSED_CAP} of the base. Rounded to two decimals.
 *
 * @param grade - The parsed teach-back grade.
 *
 * @returns Mastery gain suitable for `recordProgress`.
 *
 * @example
 * A perfect clean grade yields 0.25; the same score with the misconception
 * endorsed is capped at 0.13.
 */
export function gradeToGain(grade: ProtegeGrade): number {
  let gain = GAIN_BASE * grade.score;
  if (grade.misconceptionCaught) {
    gain += CAUGHT_BONUS * GAIN_BASE;
  }
  if (grade.misconceptionEndorsed) {
    gain = Math.min(gain, GAIN_BASE * ENDORSED_CAP);
  }
  return Math.round(gain * TWO_DECIMALS) / TWO_DECIMALS;
}

/**
 * Decides whether Pip should inject the misconception on this learner turn.
 *
 * Novices are never tested this way; apprentices are tested on learner turn
 * 3, and practitioners and experts earlier, on learner turn 2 (0-based
 * learner-turn index).
 *
 * @param opts - The 0-based learner-turn index and the learner's depth level.
 *
 * @returns `true` when the injected claim should be delivered this turn.
 *
 * @example
 * shouldInjectMisconception on turn 2 returns `false` for an apprentice and
 * `true` for a practitioner.
 */
export function shouldInjectMisconception(opts: { turnIndex: number; level: DepthLevel }): boolean {
  const rank = levelRank(opts.level);
  if (rank === levelRank("novice")) {
    return false;
  }
  if (rank === levelRank("apprentice")) {
    return opts.turnIndex === APPRENTICE_INJECT_TURN;
  }
  return opts.turnIndex === ADVANCED_INJECT_TURN;
}

/**
 * Renders a compact teach-back hand-back for the main tutor.
 *
 * The summary reports the score as a percentage, the top gap, and the
 * misconception outcome. On a score at or above 0.8 it instructs the tutor
 * to distill the learner's explanation — in the learner's own words, with an
 * Evidence section citing the teach-back score — into a learning record at
 * learning/learning-records/, after learner confirmation.
 *
 * @param opts - The topic taught and the parsed grade.
 *
 * @returns The multi-line summary string for the main tutor.
 *
 * @example
 * A grade of 0.85 on "recursion" yields a summary with "85%" and the
 * learning-record instruction; a 0.6 omits the instruction.
 */
export function protegeSummary(opts: { topic: string; grade: ProtegeGrade }): string {
  const { topic, grade } = opts;
  const lines = [
    `Teach-back on "${topic}": the learner scored ${String(Math.round(grade.score * PERCENT))}%.`,
    `Top gap: ${grade.gaps[0] ?? "none noted"}.`,
    `Misconception outcome: ${misconceptionOutcome(grade)}.`,
  ];
  if (grade.score >= RECORD_THRESHOLD) {
    lines.push(
      "Next step: after the learner confirms, distill their explanation into a learning record at learning/learning-records/ — in the learner's own words, with an Evidence section citing this teach-back score.",
    );
  }
  return lines.join("\n");
}

function misconceptionOutcome(grade: ProtegeGrade): string {
  if (grade.misconceptionEndorsed) {
    return "the learner endorsed the student's wrong claim as correct";
  }
  if (grade.misconceptionCaught) {
    return "the learner caught the student's wrong claim";
  }
  return "none stated or none addressed";
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  const candidate = start !== -1 && end > start ? raw.slice(start, end + 1) : raw.trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return null;
  }
  return isRecord(parsed) ? parsed : null;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}
