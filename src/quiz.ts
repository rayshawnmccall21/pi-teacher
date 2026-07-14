/**
 * Retrieval-practice engine behind the interactive `teacher_quiz` tool.
 *
 * Pure functions only — no Pi SDK, no I/O, no clocks — covering the whole
 * quiz loop: grading multiple-choice answers, parsing side-channel LLM grades
 * for free recall, scoring a session, converting scores into mastery gain for
 * the session overlay in `index.ts`, and building interleaved practice queues
 * per the `pi-teacher` skill contract.
 *
 * @packageDocumentation
 */

import type { LearnerProfile } from "./index.js";

/** One selectable answer in a multiple-choice quiz item. */
export interface QuizOption {
  /** Answer text shown to the learner. */
  label: string;
  /** Process-level explanation shown if this distractor is chosen. */
  whyWrong?: string;
}

/** A single retrieval-practice question. */
export interface QuizItem {
  /** Stable item identifier within the quiz. */
  id: string;
  /** Question format: multiple choice or free recall. */
  type: "mcq" | "recall";
  /** The question posed to the learner. */
  question: string;
  /** Answer choices for mcq items. */
  options?: QuizOption[];
  /** Index into {@link QuizItem.options} of the correct choice. */
  correctIndex?: number;
  /** Rubric points a recall answer is graded against. */
  expectedPoints?: string[];
  /** Mechanism-level explanation shown after answering. */
  processHint: string;
}

/** Outcome of one answered quiz item. */
export interface ItemResult {
  /** Identifier of the answered item. */
  itemId: string;
  /** Whether the answer counted as correct. */
  correct: boolean;
  /** Process-level feedback with no praise. */
  feedback: string;
  /** Confidence (1–5) the learner stated before seeing the answer. */
  confidence?: number;
}

/** A parsed side-channel LLM grade for a free-recall answer. */
export interface RecallGrade {
  /** Fraction of expected points covered, in [0,1]. */
  score: number;
  /** Expected points the answer failed to cover. */
  missingPoints: string[];
  /** Process-level feedback from the grader. */
  feedback: string;
}

/** Minimum recall score for the item to count as correct. */
export const RECALL_PASS_THRESHOLD = 0.6;

/** Mastery gain awarded for a perfect quiz; scaled linearly by the score. */
const QUIZ_GAIN_CAP = 0.2;

/** Score at or above which a learning record is suggested. */
const LEARNING_RECORD_THRESHOLD = 0.8;

/** Default mastery ceiling above which a topic is no longer quizzed. */
const DEFAULT_MAX_MASTERY = 0.8;

/** Multiplier to render a [0,1] fraction as a percentage. */
const PERCENT = 100;

/** LCG multiplier (Numerical Recipes constants). */
const LCG_MULTIPLIER = 1664525;

/** LCG increment (Numerical Recipes constants). */
const LCG_INCREMENT = 1013904223;

/** LCG modulus: 2^32. */
const LCG_MODULUS = 4294967296;

/**
 * Clamps a fraction into [0,1].
 *
 * @param value - The number to clamp.
 *
 * @returns The value constrained to the unit interval.
 *
 * @example
 * clamp01(1.4) returns `1`; clamp01(-0.2) returns `0`.
 */
function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

/**
 * Renders a [0,1] fraction as a whole-percent string.
 *
 * @param fraction - Fraction in [0,1].
 *
 * @returns The rounded percentage, e.g. `"60"`.
 *
 * @example
 * pct(0.5) returns `"50"`.
 */
function pct(fraction: number): string {
  return String(Math.round(fraction * PERCENT));
}

/**
 * Chooses the feedback for a wrong multiple-choice answer.
 *
 * @param item - The mcq item being answered.
 * @param chosen - The option the learner picked, if the index named one.
 *
 * @returns The distractor's `whyWrong`, or the process hint when absent or empty.
 *
 * @example
 * wrongFeedback(item, undefined) returns the item's process hint.
 */
function wrongFeedback(item: QuizItem, chosen: QuizOption | undefined): string {
  const whyWrong = chosen?.whyWrong ?? "";
  return whyWrong === "" ? item.processHint : whyWrong;
}

/**
 * Grades a multiple-choice answer into an {@link ItemResult}.
 *
 * The answer is correct only when `chosenIndex` matches `correctIndex` and
 * names a real option. Correct answers feed back the process hint; wrong
 * answers feed back the chosen distractor's `whyWrong` (falling back to the
 * process hint when absent or empty). Out-of-range indexes, missing options,
 * or a missing `correctIndex` all grade as incorrect with the process hint.
 *
 * @param item - The mcq item being answered.
 * @param chosenIndex - Index of the option the learner picked.
 *
 * @returns The graded result with process-level feedback.
 *
 * @example
 * gradeMcq(item, item.correctIndex ?? 0) returns a correct result whose feedback is the process hint.
 */
export function gradeMcq(item: QuizItem, chosenIndex: number): ItemResult {
  const options = item.options ?? [];
  const chosen = options[chosenIndex];
  const correct =
    chosen !== undefined && item.correctIndex !== undefined && chosenIndex === item.correctIndex;
  if (correct) {
    return { itemId: item.id, correct: true, feedback: item.processHint };
  }
  return { itemId: item.id, correct: false, feedback: wrongFeedback(item, chosen) };
}

/**
 * Attempts to parse a string as JSON, signalling failure with `undefined`.
 *
 * @param text - Candidate JSON text.
 *
 * @returns The parsed value, or `undefined` when the text is not valid JSON.
 *
 * @example
 * `tryParseJson("{}")` returns an empty object; `tryParseJson("{")` returns `undefined`.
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
 * until one yields valid JSON, so prose and code fences around the object are
 * ignored and braces inside string values do not break extraction.
 *
 * @param raw - Raw LLM output possibly wrapping a JSON object.
 *
 * @returns The parsed value, or `null` when no complete object exists.
 *
 * @example
 * `extractFirstJsonValue('note {"a":1} end')` returns `{ a: 1 }`.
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
 * `isRecord({})` returns `true`; `isRecord([])` returns `false`.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Type guard: is the value an array of strings?
 *
 * @param value - Unknown value to test.
 *
 * @returns `true` when every element is a string.
 *
 * @example
 * isStringArray(["a"]) returns `true`; isStringArray([1]) returns `false`.
 */
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((element) => typeof element === "string");
}

/**
 * Validates a parsed object as a {@link RecallGrade}, clamping the score.
 *
 * @param value - Parsed JSON object to validate.
 *
 * @returns The grade, or `null` when a field is missing or mistyped.
 *
 * @example
 * `toRecallGrade({ score: 2, missingPoints: [], feedback: "f" })` returns a grade with score `1`.
 */
function toRecallGrade(value: Record<string, unknown>): RecallGrade | null {
  const score = value["score"];
  const missingPoints = value["missingPoints"];
  const feedback = value["feedback"];
  if (typeof score !== "number" || !isStringArray(missingPoints) || typeof feedback !== "string") {
    return null;
  }
  return { score: clamp01(score), missingPoints, feedback };
}

/**
 * Parses raw grader-LLM output into a {@link RecallGrade}.
 *
 * Tolerant extraction: finds the first `{...}` JSON object in the text (LLM
 * output may wrap it in prose or code fences), validates the shape, and
 * clamps the score into [0,1].
 *
 * @param raw - Raw text from the grading LLM.
 *
 * @returns The parsed grade, or `null` when the output is unusable.
 *
 * @example
 * `parseRecallGrade('ok: {"score":0.5,"missingPoints":["x"],"feedback":"f"}')` returns that grade.
 */
export function parseRecallGrade(raw: string): RecallGrade | null {
  const value = extractFirstJsonValue(raw);
  if (!isRecord(value)) {
    return null;
  }
  return toRecallGrade(value);
}

/**
 * Converts a recall grade into an {@link ItemResult}.
 *
 * The item counts correct at or above {@link RECALL_PASS_THRESHOLD}. Grader
 * feedback is passed through; an empty feedback string falls back to the
 * item's process hint so the learner always sees a mechanism.
 *
 * @param opts - The recall item and its parsed grade.
 *
 * @returns The graded result for the session.
 *
 * @example
 * `recallResult({ item, grade: { score: 0.7, missingPoints: [], feedback: "f" } })` returns a correct result.
 */
export function recallResult(opts: { item: QuizItem; grade: RecallGrade }): ItemResult {
  const feedback = opts.grade.feedback === "" ? opts.item.processHint : opts.grade.feedback;
  return {
    itemId: opts.item.id,
    correct: opts.grade.score >= RECALL_PASS_THRESHOLD,
    feedback,
  };
}

/**
 * Computes the fraction of quiz items answered correctly.
 *
 * @param results - Graded results for the session.
 *
 * @returns Fraction correct in [0,1]; `0` when there are no results.
 *
 * @example
 * quizScore of one correct and one incorrect result returns `0.5`.
 */
export function quizScore(results: ItemResult[]): number {
  if (results.length === 0) {
    return 0;
  }
  return results.filter((result) => result.correct).length / results.length;
}

/**
 * Converts a quiz score into a mastery gain for `recordProgress`.
 *
 * The gain is the score fraction scaled by {@link QUIZ_GAIN_CAP} (0.2), so a
 * perfect quiz moves mastery by at most 0.2; out-of-range fractions are
 * clamped into [0,1] first.
 *
 * @param scoreFraction - Quiz score in [0,1] from {@link quizScore}.
 *
 * @returns Mastery gain in [0, 0.2].
 *
 * @example
 * gainFromQuiz(0.5) returns `0.1`.
 */
export function gainFromQuiz(scoreFraction: number): number {
  return clamp01(scoreFraction) * QUIZ_GAIN_CAP;
}

/**
 * Chooses the closing instruction line for a quiz report.
 *
 * @param results - Graded results for the session.
 *
 * @returns A learning-record suggestion, a reteach list, or a rerun request.
 *
 * @example
 * closingLine of all-correct results suggests a learning record.
 */
function closingLine(results: ItemResult[]): string {
  if (quizScore(results) >= LEARNING_RECORD_THRESHOLD) {
    return "Understanding demonstrated: suggest a learning record in learning/learning-records/ (per skills/pi-teacher/LEARNING-RECORD-FORMAT.md).";
  }
  const weakest = results.filter((result) => !result.correct).map((result) => result.itemId);
  if (weakest.length === 0) {
    return "No evidence collected: run the quiz again before recording anything.";
  }
  return `Below the learning-record bar: reteach ${weakest.join(", ")} before quizzing again.`;
}

/**
 * Builds a multi-line quiz report for the teaching LLM.
 *
 * Lists each item as `✓`/`✗` with its process-level feedback, the total score
 * as a percentage, and a closing instruction: at or above 80% it suggests a
 * learning record in `learning/learning-records/` (per
 * `skills/pi-teacher/LEARNING-RECORD-FORMAT.md`); below that it names the
 * weakest items to reteach.
 *
 * @param opts - The quiz topic and its graded results.
 *
 * @returns The report as newline-joined lines.
 *
 * @example
 * `summariseQuiz({ topic: "closures", results })` returns a report starting with the topic line.
 */
export function summariseQuiz(opts: { topic: string; results: ItemResult[] }): string {
  const lines = [`Quiz report — ${opts.topic}`];
  for (const result of opts.results) {
    lines.push(`${result.correct ? "✓" : "✗"} ${result.itemId}: ${result.feedback}`);
  }
  lines.push(`Score: ${pct(quizScore(opts.results))}%`);
  lines.push(closingLine(opts.results));
  return lines.join("\n");
}

/**
 * Builds the system prompt for the side-channel recall-grading LLM.
 *
 * Instructs the grader to judge the learner's free-recall answer ONLY against
 * the item's expected points, to output strict JSON of the shape
 * `{"score":0..1,"missingPoints":[],"feedback":"…"}`, and to keep feedback
 * process-level with no praise.
 *
 * @param item - The recall item whose answer will be graded.
 *
 * @returns The grader system prompt.
 *
 * @example
 * buildGraderPrompt(item) returns a prompt listing each expected point as a bullet.
 */
export function buildGraderPrompt(item: QuizItem): string {
  const points = (item.expectedPoints ?? []).map((point) => `- ${point}`).join("\n");
  return [
    "You are a strict recall grader inside the pi-teacher quiz loop.",
    `Question: ${item.question}`,
    "Grade the learner's free-recall answer ONLY against these expected points:",
    points,
    'Output strict JSON and nothing else: {"score":0..1,"missingPoints":[],"feedback":"…"}.',
    "score is the fraction of expected points the answer covers.",
    "missingPoints lists the expected points the answer failed to cover, verbatim.",
    "feedback must be process-level — explain the mechanism behind any gap — and contain no praise.",
  ].join("\n");
}

/**
 * Advances the linear congruential generator by one step.
 *
 * @param state - Current non-negative integer state.
 *
 * @returns The next state in [0, 2^32).
 *
 * @example
 * nextLcg(0) returns `1013904223`.
 */
function nextLcg(state: number): number {
  return (LCG_MULTIPLIER * state + LCG_INCREMENT) % LCG_MODULUS;
}

/**
 * Shuffles topics deterministically by drawing LCG picks from a pool.
 *
 * @param topics - Topics to shuffle; the input is not mutated.
 * @param seed - Seed normalised to a non-negative integer.
 *
 * @returns A new array with the same topics in seeded order.
 *
 * @example
 * shuffle(["a", "b"], 42) always returns the same order for seed 42.
 */
function shuffle(topics: string[], seed: number): string[] {
  const pool = [...topics];
  const result: string[] = [];
  let state = Math.floor(Math.abs(seed)) % LCG_MODULUS;
  while (pool.length > 0) {
    state = nextLcg(state);
    result.push(...pool.splice(state % pool.length, 1));
  }
  return result;
}

/**
 * Counts occurrences of a topic in the pool.
 *
 * @param pool - Remaining topics.
 * @param topic - Topic to count.
 *
 * @returns How many times the topic appears.
 *
 * @example
 * countOf(["a", "a", "b"], "a") returns `2`.
 */
function countOf(pool: string[], topic: string): number {
  return pool.filter((candidate) => candidate === topic).length;
}

/**
 * Picks the pool index to emit next during the greedy repair pass.
 *
 * Prefers the most frequent remaining topic that differs from the last
 * emitted one (which avoids adjacent duplicates whenever avoidable); when
 * every remaining topic equals the last one, index 0 is forced.
 *
 * @param pool - Remaining topics in shuffled order.
 * @param last - The topic emitted immediately before, if any.
 *
 * @returns The index in `pool` to emit next.
 *
 * @example
 * pickIndex(["b", "a", "a"], undefined) returns `1`, the most frequent topic.
 */
function pickIndex(pool: string[], last: string | undefined): number {
  let best = -1;
  let bestCount = -1;
  for (const [index, topic] of pool.entries()) {
    if (topic === last) {
      continue;
    }
    const count = countOf(pool, topic);
    if (count > bestCount) {
      best = index;
      bestCount = count;
    }
  }
  return best === -1 ? 0 : best;
}

/**
 * Builds a deterministic interleaved practice queue from topic slugs.
 *
 * The topics are shuffled with a small seeded LCG (same seed, same queue) and
 * then greedily repaired so no two adjacent entries are equal whenever the
 * multiset allows it: each step emits the most frequent remaining topic that
 * differs from the previous entry.
 *
 * @param opts - The topics to interleave and the deterministic seed.
 *
 * @returns A new array containing every input topic in practice order.
 *
 * @example
 * `interleaveQueue({ topics: ["a", "a", "b"], seed: 1 })` returns `["a", "b", "a"]`.
 */
export function interleaveQueue(opts: { topics: string[]; seed: number }): string[] {
  const pool = shuffle(opts.topics, opts.seed);
  const queue: string[] = [];
  while (pool.length > 0) {
    const index = pickIndex(pool, queue[queue.length - 1]);
    queue.push(...pool.splice(index, 1));
  }
  return queue;
}

/**
 * Lists the topic slugs due for retrieval practice, weakest first.
 *
 * A topic is due while its mastery sits below the ceiling (default 0.8, the
 * promotion threshold), so freshly promoted topics drop out of rotation.
 *
 * @param opts - The learner profile and an optional mastery ceiling.
 *
 * @returns Due topic slugs ordered by ascending mastery.
 *
 * @example
 * `dueQuizTopics({ profile })` lists every topic under 0.8 mastery, weakest first.
 */
export function dueQuizTopics(opts: { profile: LearnerProfile; maxMastery?: number }): string[] {
  const ceiling = opts.maxMastery ?? DEFAULT_MAX_MASTERY;
  return Object.values(opts.profile.topics)
    .filter((state) => state.mastery < ceiling)
    .sort((a, b) => a.mastery - b.mastery)
    .map((state) => state.topic);
}
