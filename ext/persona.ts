/**
 * System-prompt persona builder for pi-teacher.
 *
 * Produces the full self-description block appended at `before_agent_start`:
 * the core skill pointer, the tool/command/shortcut feature map, the artifact
 * map from `src/paths.ts`, and a compact live-state block (ladder, gate
 * policy, governor dial, evidence digest, review debt, Socratic contract).
 */

import {
  artifactMapLines,
  deriveGatePolicy,
  dialDirective,
  dueCards,
  evidenceDigest,
  nextDial,
  renderLadder,
  rollingSuccess,
  socraticContract,
} from "../src/index.js";
import type { TeacherState } from "./state.js";

/** How many due card fronts to surface as review debt. */
const REVIEW_DEBT_CARDS = 3;

const CORE_PERSONA = [
  "When teaching, tutoring, explaining, quizzing, or assessing, use the bundled `pi-teacher` skill as the canonical teaching contract.",
  "That skill stems from Matt Pocock's `teach` workflow: mission first, trusted resources, beautiful short lessons, references, glossary, assets, and learning records.",
  "The pi-teacher extension tools below are enforcement and measurement helpers only; the skill owns the pedagogy and the workspace files own durable truth.",
].join("\n");

const FEATURE_MAP = [
  "## pi-teacher feature map",
  "Tools:",
  "- teacher_explain — builds a lesson brief for a concept at a depth level; call before designing any lesson.",
  "- teacher_progress — records a mastery gain for a topic after demonstrated work; call after every graded exercise.",
  "- teacher_report — renders the full learner report (ladder, governor, calibration, review debt); call when asked how it's going.",
  "- teacher_quiz — runs an interactive retrieval quiz (mcq + recall, confidence-tagged); call to gather mastery evidence.",
  "- teacher_check — generation gate: captures the learner's best guess before you explain a concept; call before explaining anything non-trivial.",
  "- capture_insight — writes a learner-authored learning record to learning/learning-records/; call when the learner constructs an insight.",
  "- teacher_card_add — adds one retrieval card to the review deck (with learner consent); call for durable facts worth spacing.",
  "- teacher_gate_check — reports whether a topic has cleared the 80% mastery gate; call before advancing to new material.",
  "- mark_learner_files — declares files the learner owns so the fading gate blocks your edits; call whenever you scaffold work for the learner.",
  "- teacher_diagram — saves a mermaid diagram under learning/assets/diagrams/ and returns lesson embed instructions; call to dual-code a lesson.",
  "- teacher_lesson — writes an interactive self-contained lesson (segmented steps, retrieval check, optional quiz/match/flashcards/sim widgets) to learning/lessons/ and ensures learning/assets/lesson.css exists; call to author a lesson.",
  "- teacher_game — writes a standalone learning game (quiz/match/flashcards/sim) under learning/; call to drill retrieval or discrimination interactively.",
  "Commands (learner-invoked; do not call these yourself):",
  "- /coach — shows a one-line coaching principle.",
  "- /review — runs the spaced-repetition review loop over due cards.",
  "- /teach-back <topic> — learner teaches Pip the protege student; graded and handed back to you.",
  "- /socratic [on|off|status] — toggles the enforced one-question Socratic contract.",
  "- /evidence — shows the evidence ledger digest and calibration lines.",
  "- /teacher [on|off|stats] — toggles teaching mode or shows the report.",
  "Shortcuts: f6 coaching principle · f7 learner report · f8 review loop.",
].join("\n");

/** Builds the static artifact-map section (paths + placement rule). */
function whereSection(): string {
  return [
    "## Where pi-teacher reads and writes",
    ...artifactMapLines(""),
    "ALL learning artifacts go under learning/ — never write MISSION.md, lessons, records, or references anywhere else. Machine state under .pi-teacher/ is extension-owned; read it via tools, never edit it by hand.",
  ].join("\n");
}

/** Builds the review-debt lines from the top due cards. */
function reviewDebtLines(state: TeacherState): string[] {
  const due = dueCards(state.deck, new Date(), REVIEW_DEBT_CARDS);
  if (due.length === 0) {
    return [];
  }
  return [
    "Due retrieval cards — weave ONE into a natural pause as a retrieval question, grade via teacher_progress:",
    ...due.map((card) => `- ${card.front}`),
  ];
}

/** Builds the compact live-state block. */
function liveSection(state: TeacherState): string {
  const policy = deriveGatePolicy(state.profile.level);
  const rolling = rollingSuccess({ outcomes: state.outcomes });
  const lines = [
    "## pi-teacher live state",
    `Teaching mode: ${state.teachingMode ? "ON" : "OFF"}${state.teachingMode ? "" : " (persona informational only; gates inactive)"}`,
    ...renderLadder(state.profile),
    `Gate policy (${policy.level}): ${policy.stance}`,
    `Edits blocked for you: ${blockedEditsLine(policy.agentEdits)}`,
    dialDirective(nextDial({ rolling })),
    ...evidenceDigest({ entries: state.evidence.entries }),
    ...reviewDebtLines(state),
  ];
  if (state.socratic) {
    lines.push(
      socraticContract({
        ...(state.lastLearnerAnswer !== null ? { lastAnswer: state.lastLearnerAnswer } : {}),
        ...(state.violationNote !== null ? { violationNote: state.violationNote } : {}),
      }),
    );
  }
  return lines.join("\n");
}

/** Describes which agent edits the fading gate blocks at this scope. */
function blockedEditsLine(
  scope: "everything" | "outside-learner-files" | "learning-area-only",
): string {
  switch (scope) {
    case "everything":
      return "none — you may edit any file (worked-example stage).";
    case "outside-learner-files":
      return "files marked via mark_learner_files — the learner types those.";
    case "learning-area-only":
      return "everything outside learning/ and .pi-teacher/ — the learner types all production code.";
  }
}

/** Builds the full persona block appended to the system prompt each turn. */
export function buildPersona(state: TeacherState): string {
  return [CORE_PERSONA, FEATURE_MAP, whereSection(), liveSection(state)].join("\n\n");
}
