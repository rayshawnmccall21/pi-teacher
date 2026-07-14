/**
 * Shared in-memory + persisted teacher state for the pi-teacher extension.
 *
 * One `TeacherState` instance lives for the whole extension. The persisted
 * portion round-trips through `.pi-teacher/profile.json` (tolerant parser:
 * anything malformed degrades to defaults), the deck through
 * `.pi-teacher/deck.json`, and the evidence ledger through
 * `.pi-teacher/evidence.json`. All locations come from `src/paths.ts`.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  emptyDeck,
  emptyEvidence,
  isDepthLevel,
  newProfile,
  parseDeck,
  parseEvidence,
  serializeDeck,
  serializeEvidence,
  workspacePaths,
  type Deck,
  type EvidenceFile,
  type LearnerProfile,
  type Outcome,
  type TopicState,
} from "../src/index.js";

/** Schema version written into `.pi-teacher/profile.json`. */
const PROFILE_VERSION = 1;

/** Full runtime state for the pi-teacher extension. */
export interface TeacherState {
  /** Workspace root the state was loaded from ("" until first load). */
  root: string;
  /** Whether state has been loaded from disk at least once. */
  loaded: boolean;
  /** The single learner's adaptive profile. */
  profile: LearnerProfile;
  /** Whether teaching mode (gates, persona, recall checks) is active. */
  teachingMode: boolean;
  /** Whether the enforced Socratic contract is active. */
  socratic: boolean;
  /** Paths the learner owns; the fading gate blocks agent edits to them. */
  learnerFiles: string[];
  /** Practice outcomes feeding the ~80% success governor. */
  outcomes: Outcome[];
  /** ISO timestamp of the last end-of-turn recall offer, or null. */
  lastRecallOfferAt: string | null;
  /** The learner's most recent message (Socratic contingency anchor). */
  lastLearnerAnswer: string | null;
  /** Socratic precheck violation to correct next turn, or null. */
  violationNote: string | null;
  /** Whether an interactive modal dialog is currently open (prevents concurrent modals from wedging the session). */
  dialogBusy: boolean;
  /** Pending predict-before-run predictions keyed by tool call id. */
  pendingPredictions: Map<string, string>;
  /** Epoch ms of the last prediction ask (throttles the prompt). */
  lastPredictionAskAt: number | null;
  /** Spaced-repetition deck (persisted at .pi-teacher/deck.json). */
  deck: Deck;
  /** Evidence ledger (persisted at .pi-teacher/evidence.json). */
  evidence: EvidenceFile;
}

/** Creates the initial (not yet loaded) teacher state. */
export function createTeacherState(): TeacherState {
  return {
    root: "",
    loaded: false,
    profile: newProfile("learner"),
    teachingMode: false,
    socratic: false,
    learnerFiles: [],
    outcomes: [],
    lastRecallOfferAt: null,
    lastLearnerAnswer: null,
    violationNote: null,
    dialogBusy: false,
    pendingPredictions: new Map<string, string>(),
    lastPredictionAskAt: null,
    deck: emptyDeck(),
    evidence: emptyEvidence(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTopicState(value: unknown): value is TopicState {
  return (
    isRecord(value) &&
    typeof value["topic"] === "string" &&
    typeof value["mastery"] === "number" &&
    typeof value["attempts"] === "number"
  );
}

function isLearnerProfile(value: unknown): value is LearnerProfile {
  if (!isRecord(value) || typeof value["id"] !== "string") {
    return false;
  }
  const level = value["level"];
  if (typeof level !== "string" || !isDepthLevel(level)) {
    return false;
  }
  const topics = value["topics"];
  return isRecord(topics) && Object.values(topics).every(isTopicState);
}

function isOutcome(value: unknown): value is Outcome {
  return (
    isRecord(value) &&
    typeof value["topic"] === "string" &&
    typeof value["success"] === "number" &&
    typeof value["at"] === "string"
  );
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function readFileOrNull(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function parseJsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Applies profile.json defaults onto the state for a given root. */
function applyProfileDefaults(state: TeacherState, root: string): void {
  state.profile = newProfile("learner");
  state.teachingMode = existsSync(workspacePaths(root).mission);
  state.socratic = false;
  state.learnerFiles = [];
  state.outcomes = [];
  state.lastRecallOfferAt = null;
}

/** Applies a persisted profile.json payload; falls back to defaults on any problem. */
function applyPersistedProfile(state: TeacherState, root: string, raw: unknown): void {
  applyProfileDefaults(state, root);
  if (!isRecord(raw) || raw["version"] !== PROFILE_VERSION || !isLearnerProfile(raw["profile"])) {
    return;
  }
  state.profile = raw["profile"];
  if (typeof raw["teachingMode"] === "boolean") {
    state.teachingMode = raw["teachingMode"];
  }
  if (typeof raw["socratic"] === "boolean") {
    state.socratic = raw["socratic"];
  }
  if (isStringArray(raw["learnerFiles"])) {
    state.learnerFiles = raw["learnerFiles"];
  }
  if (Array.isArray(raw["outcomes"])) {
    state.outcomes = raw["outcomes"].filter(isOutcome);
  }
  if (typeof raw["lastRecallOfferAt"] === "string") {
    state.lastRecallOfferAt = raw["lastRecallOfferAt"];
  }
}

/** Loads all persisted state (profile, deck, evidence) from disk under `root`. */
export function loadState(state: TeacherState, root: string): void {
  state.root = root;
  state.loaded = true;
  const paths = workspacePaths(root);
  const profileText = readFileOrNull(paths.profile);
  applyPersistedProfile(state, root, profileText === null ? null : parseJsonOrNull(profileText));
  const deckText = readFileOrNull(paths.deck);
  state.deck = deckText === null ? emptyDeck() : parseDeck(deckText);
  const evidenceText = readFileOrNull(paths.evidence);
  state.evidence = evidenceText === null ? emptyEvidence() : parseEvidence(evidenceText);
}

/** Loads state lazily on first access (tool calls may arrive before session_start). */
export function ensureLoaded(state: TeacherState, root: string): void {
  if (!state.loaded || state.root !== root) {
    loadState(state, root);
  }
}

function writeFileCreatingDirs(path: string, contents: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents, "utf8");
}

/** Persists the profile portion of the state to `.pi-teacher/profile.json`. */
export function saveProfile(state: TeacherState): void {
  const payload = {
    version: PROFILE_VERSION,
    profile: state.profile,
    teachingMode: state.teachingMode,
    socratic: state.socratic,
    learnerFiles: state.learnerFiles,
    outcomes: state.outcomes,
    lastRecallOfferAt: state.lastRecallOfferAt,
  };
  writeFileCreatingDirs(
    workspacePaths(state.root).profile,
    `${JSON.stringify(payload, null, 2)}\n`,
  );
}

/** Persists the deck to `.pi-teacher/deck.json`. */
export function saveDeck(state: TeacherState): void {
  writeFileCreatingDirs(workspacePaths(state.root).deck, serializeDeck(state.deck));
}

/** Persists the evidence ledger to `.pi-teacher/evidence.json`. */
export function saveEvidence(state: TeacherState): void {
  writeFileCreatingDirs(workspacePaths(state.root).evidence, serializeEvidence(state.evidence));
}
