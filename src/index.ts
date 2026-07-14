/**
 * Core adaptive-teaching engine for pi-teacher.
 *
 * Pure functions only — no Pi SDK imports — so the quality gates (coverage
 * floor, CRAP, complexity) can run against deterministic, testable logic. The
 * Pi-facing surface in `extension.ts` is a thin adapter over these.
 *
 * The core teaching contract lives in `skills/pi-teacher/SKILL.md`, derived
 * from Matt Pocock's `teach` skill. This engine is only Pi Teacher's ephemeral
 * session overlay: a student has per-topic *mastery* in [0,1] and a global
 * *level* (the ceiling they currently operate at). Teaching raises mastery;
 * crossing a threshold promotes the level. Durable learning belongs in the
 * workspace files (`MISSION.md`, `RESOURCES.md`, lessons, references, and
 * learning records).
 *
 * @packageDocumentation
 */

/** Depth a concept is explained at. Ordered floor → ceiling. */
export type DepthLevel = "novice" | "apprentice" | "practitioner" | "expert";

/** A single topic's learning state. */
export interface TopicState {
  /** Topic identifier (kebab-case slug). */
  topic: string;
  /** Mastery in [0,1]. */
  mastery: number;
  /** Attempts (explanations + quizzes) logged for this topic. */
  attempts: number;
}

/** Full learner profile, the evolving tailoring state. */
export interface LearnerProfile {
  /** Learner id. */
  id: string;
  /** Current operating depth level. */
  level: DepthLevel;
  /** Per-topic state keyed by topic slug. */
  topics: Record<string, TopicState>;
}

/** Mastery required to advance from one level to the next. */
export const PROMOTION_THRESHOLD = 0.8;

/** Multiplier to render a [0,1] mastery fraction as a percentage string. */
const PERCENT = 100;

/** Ordered levels, lowest first. */
export const LEVEL_ORDER: readonly DepthLevel[] = [
  "novice",
  "apprentice",
  "practitioner",
  "expert",
];

/**
 * Type guard: is the string a valid {@link DepthLevel}?
 *
 * @param value - Raw string to test.
 *
 * @returns `true` when `value` matches a known depth level.
 *
 * @example
 * isDepthLevel("expert") returns `true`; isDepthLevel("wizard") returns `false`.
 */
export function isDepthLevel(value: string): value is DepthLevel {
  return LEVEL_ORDER.some((level) => level === value);
}

/**
 * Clamps a value into [min, max].
 *
 * @param value - The number to clamp.
 * @param min - Lower bound.
 * @param max - Upper bound.
 *
 * @returns `value` constrained to the range, or `min`/`max` at the bounds.
 *
 * @example
 * clamp(1.2, 0, 1) returns `1`; clamp(-3, 0, 1) returns `0`.
 */
export function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

/**
 * Parses a level string into a {@link DepthLevel}, defaulting to novice.
 *
 * @param raw - Raw level text from user input.
 *
 * @returns The matching depth level, or "novice" when unrecognized.
 *
 * @example
 * parseLevel("practitioner") returns `"practitioner"`; parseLevel("nonsense") returns `"novice"`.
 */
export function parseLevel(raw: string): DepthLevel {
  const normalised = raw.trim().toLowerCase();
  return isDepthLevel(normalised) ? normalised : "novice";
}

/**
 * Ranks a level on the {@link LEVEL_ORDER} ladder (0 = novice … 3 = expert).
 *
 * @param level - The depth level to rank.
 *
 * @returns Numeric rank of the level.
 *
 * @example
 * levelRank("expert") returns `3`.
 */
export function levelRank(level: DepthLevel): number {
  return LEVEL_ORDER.indexOf(level);
}

/**
 * Creates a fresh learner profile at the novice level.
 *
 * @param id - Learner identifier.
 *
 * @returns A new profile with an empty topic map.
 *
 * @example
 * newProfile("student-1") returns a profile at the novice level with no topics.
 */
export function newProfile(id: string): LearnerProfile {
  return { id, level: "novice", topics: {} };
}

/**
 * Records a learning event for a topic and returns the updated topic state.
 *
 * Mastery rises by `gain` (clamped to [0,1]). Unknown topics are seeded at 0.
 *
 * @param profile - The learner profile (mutated in place by reference).
 * @param topic - Topic slug to record against.
 * @param gain - Mastery delta to add (e.g. 0.15 for a clear explanation).
 *
 * @returns The updated {@link TopicState} for that topic.
 *
 * @example
 * Calling `recordProgress(profile, "recursion", 0.2)` bumps the recursion
 * topic mastery by 0.2 and returns its new state.
 */
export function recordProgress(profile: LearnerProfile, topic: string, gain: number): TopicState {
  const slug = topic.trim().toLowerCase();
  const current = profile.topics[slug] ?? { topic: slug, mastery: 0, attempts: 0 };
  const next: TopicState = {
    topic: slug,
    mastery: clamp(current.mastery + gain, 0, 1),
    attempts: current.attempts + 1,
  };
  profile.topics[slug] = next;
  return next;
}

/**
 * Promotes the learner's level if their average mastery clears the threshold.
 *
 * Promotion climbs one rung when the mean mastery across all topics reaches
 * {@link PROMOTION_THRESHOLD} and a higher rung exists. Call after recording
 * progress.
 *
 * @param profile - The learner profile (possibly mutated).
 *
 * @returns The new level, which may equal the old one.
 *
 * @example
 * With two topics at 0.85 and 0.9, promotion lifts an apprentice to practitioner.
 */
export function maybePromote(profile: LearnerProfile): DepthLevel {
  const values = Object.values(profile.topics);
  if (values.length === 0) {
    return profile.level;
  }
  const mean = values.reduce((sum, state) => sum + state.mastery, 0) / values.length;
  if (mean < PROMOTION_THRESHOLD) {
    return profile.level;
  }
  const rank = levelRank(profile.level);
  const top = LEVEL_ORDER.length - 1;
  if (rank >= top) {
    return profile.level;
  }
  profile.level = LEVEL_ORDER[rank + 1] ?? "expert";
  return profile.level;
}

/**
 * Builds a pi-teacher lesson brief for a concept at the learner's level.
 *
 * Returns a terse teaching brief the agent expands into a mission-tied lesson:
 * workspace checks, target depth, concrete framing, and durable artifact hints.
 * Lower levels get analogies and a glossary hook; higher levels get edge
 * cases and trade-offs.
 *
 * @param concept - The thing being explained.
 * @param level - The depth to target.
 *
 * @returns A structured brief string.
 *
 * @example
 * Calling `buildExplanation("closures", "apprentice")` returns a brief
 * anchored at apprentice depth with analogy and vocabulary sections.
 */
export function buildExplanation(concept: string, level: DepthLevel): string {
  const lower = levelRank(level) <= levelRank("apprentice");
  const focus = lower
    ? "analogy → vocabulary → minimal example"
    : "edge cases → trade-offs → non-obvious failure modes";
  const sections = [
    "Core skill: pi-teacher (derived from Matt Pocock's teach workflow)",
    `Concept: ${concept}`,
    "Workspace: tie to learning/MISSION.md, prefer learning/RESOURCES.md, and keep the durable record in learning/lessons, learning/reference, and learning/learning-records.",
    `Target depth: ${level} (rank ${String(levelRank(level))}/${String(LEVEL_ORDER.length - 1)})`,
    `Focus: ${focus}`,
    lower
      ? "Anchor: open with a relatable analogy, then define each new term before first use."
      : "Anchor: assume fluency; stress assumptions, limits, and where intuition breaks.",
    "Exit: ask one retrieval-practice question; write a learning record only after demonstrated understanding.",
  ];
  return sections.join("\n");
}

/**
 * Renders a [0,1] mastery fraction as a whole-percent string.
 *
 * @param fraction - Mastery fraction in [0,1].
 *
 * @returns The percentage as a string, e.g. `"60"`.
 *
 * @example
 * pctOf(0.6) returns `"60"`.
 */
export function pctOf(fraction: number): string {
  return String(Math.round(fraction * PERCENT));
}

/**
 * Summarises a learner's state for reporting (tools, commands, the persona).
 *
 * @param profile - The learner profile to summarise.
 *
 * @returns A human-readable one-liner plus per-topic breakdown lines.
 *
 * @example
 * For a profile with recursion at 0.6 mastery, the summary lists the topic
 * and its mastery percentage.
 */
export function summarise(profile: LearnerProfile): string {
  const topicCount = Object.keys(profile.topics).length;
  const lines = [`Learner ${profile.id} — level: ${profile.level}, topics: ${String(topicCount)}`];
  for (const state of Object.values(profile.topics)) {
    lines.push(
      `  • ${state.topic}: ${pctOf(state.mastery)}% mastery (${String(state.attempts)} attempts)`,
    );
  }
  return lines.join("\n");
}

// --- Public engine API re-exports -----------------------------------------
// Explicit named re-exports for every engine module, so the package entry
// exposes the whole pure API surface (and knip sees each symbol as public).
// Collision note: quiz.ts and protege.ts both export `buildGraderPrompt`;
// they are re-exported as `buildRecallGraderPrompt` and
// `buildTeachBackGraderPrompt` respectively.

export {
  LEARNING_DIR,
  STATE_DIR,
  artifactMapLines,
  isWithinLearningArea,
  workspacePaths,
  type WorkspacePaths,
} from "./paths.js";

export {
  nextArtifactName,
  renderRecord,
  slugify,
  validateRecord,
  type LearningRecordInput,
  type NextArtifactNameOptions,
} from "./records.js";

export {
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
  type CardSource,
  type CardState,
  type Deck,
  type DueSummary,
  type ReviewGrade,
  type ReviewLogEntry,
} from "./scheduler.js";

export {
  glossaryCard,
  missingGlossaryCards,
  parseGlossary,
  recordCardId,
  slugifyTerm,
  unharvestedRecords,
  type GlossaryEntry,
} from "./harvest.js";

export {
  RECALL_PASS_THRESHOLD,
  buildGraderPrompt as buildRecallGraderPrompt,
  dueQuizTopics,
  gainFromQuiz,
  gradeMcq,
  interleaveQueue,
  parseRecallGrade,
  quizScore,
  recallResult,
  summariseQuiz,
  type ItemResult,
  type QuizItem,
  type QuizOption,
  type RecallGrade,
} from "./quiz.js";

export {
  addEvidence,
  brierScore,
  calibrationBins,
  calibrationLines,
  confidenceToProbability,
  emptyEvidence,
  evidenceDigest,
  parseEvidence,
  serializeEvidence,
  topicSummaries,
  weakestFirst,
  type CalibrationBin,
  type EvidenceEntry,
  type EvidenceFile,
  type TopicEvidence,
} from "./evidence.js";

export {
  blockReason,
  deriveGatePolicy,
  gateAnnotation,
  gateStatus,
  renderLadder,
  shouldBlockEdit,
  wantsAdvance,
  type EditScope,
  type GatePolicy,
  type GateStatus,
} from "./gate.js";

export {
  GOVERNOR_WINDOW,
  MIN_SAMPLES,
  TARGET_SUCCESS,
  dialDirective,
  gainFromOutcome,
  governorLine,
  nextDial,
  rollingSuccess,
  type Dial,
  type Outcome,
} from "./governor.js";

export {
  CAUGHT_BONUS,
  ENDORSED_CAP,
  PROTEGE_MAX_TURNS,
  buildGraderPrompt as buildTeachBackGraderPrompt,
  buildMisconceptionPrompt,
  buildStudentPrompt,
  gradeToGain,
  parseGrade,
  parseMisconception,
  protegeSummary,
  shouldInjectMisconception,
  type ProtegeGrade,
  type ProtegeTurn,
} from "./protege.js";

export {
  checkReturnText,
  countQuestions,
  elaborationPrompt,
  parseInterrogative,
  precheckTurn,
  predictionText,
  socraticContract,
  type Interrogative,
} from "./socratic.js";
