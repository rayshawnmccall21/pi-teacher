/**
 * Mastery gate and fading/scaffolding policy for pi-teacher.
 *
 * The depth ladder from `index.ts` becomes a control signal deciding who may
 * type: low-mastery topics gate topic advancement, and the learner's level
 * derives an edit-scope policy that fades agent assistance as competence
 * grows (worked example → completion → review → transfer).
 *
 * Pure functions only — no Pi SDK imports — so the quality gates can run
 * against deterministic, testable logic.
 *
 * @packageDocumentation
 */

import { PROMOTION_THRESHOLD, pctOf, type DepthLevel, type LearnerProfile } from "./index.js";

/** A topic's standing against the mastery gate. */
export interface GateStatus {
  /** Topic identifier (kebab-case slug). */
  topic: string;
  /** Current mastery in [0,1]. */
  mastery: number;
  /** Mastery required to clear the gate ({@link PROMOTION_THRESHOLD}). */
  needed: number;
  /** Whether the topic has cleared the gate. */
  mastered: boolean;
}

/** Segments in a rendered mastery bar. */
const BAR_SEGMENTS = 10;

/** Filled segment glyph for the mastery bar. */
const BAR_FILLED = "▓";

/** Empty segment glyph for the mastery bar. */
const BAR_EMPTY = "░";

/** Extra spaces between the padded topic name and its bar. */
const NAME_GAP = "  ";

/**
 * Reads a topic's standing against the mastery gate.
 *
 * @param profile - The learner profile to inspect.
 * @param topic - Topic slug to check (trimmed and lower-cased).
 *
 * @returns The topic's {@link GateStatus}; unknown topics report zero mastery.
 *
 * @example
 * With closures at 0.72 mastery, `gateStatus(profile, "closures")` returns
 * `{ topic: "closures", mastery: 0.72, needed: 0.8, mastered: false }`.
 */
export function gateStatus(profile: LearnerProfile, topic: string): GateStatus {
  const slug = topic.trim().toLowerCase();
  const mastery = profile.topics[slug]?.mastery ?? 0;
  return {
    topic: slug,
    mastery,
    needed: PROMOTION_THRESHOLD,
    mastered: mastery >= PROMOTION_THRESHOLD,
  };
}

/**
 * Renders the learner's depth ladder as aligned mastery bars.
 *
 * Each topic gets one line — name padded to the longest topic, a ten-segment
 * bar, and a percentage — followed by a level line naming the promotion bar.
 *
 * @param profile - The learner profile to render.
 *
 * @returns One line per topic plus a final level line, or a single
 * "no topics tracked yet" line for an empty profile.
 *
 * @example
 * With closures at 0.72, the first line is `"closures  ▓▓▓▓▓▓▓░░░ 72%"`.
 */
export function renderLadder(profile: LearnerProfile): string[] {
  const states = Object.values(profile.topics);
  if (states.length === 0) {
    return [`level: ${profile.level} — no topics tracked yet`];
  }
  const widest = Math.max(...states.map((state) => state.topic.length));
  const lines = states.map((state) => {
    const filled = Math.round(state.mastery * BAR_SEGMENTS);
    const bar = BAR_FILLED.repeat(filled) + BAR_EMPTY.repeat(BAR_SEGMENTS - filled);
    return `${state.topic.padEnd(widest)}${NAME_GAP}${bar} ${pctOf(state.mastery)}%`;
  });
  lines.push(`level: ${profile.level} (promotion at ${pctOf(PROMOTION_THRESHOLD)}% avg mastery)`);
  return lines;
}

/**
 * Builds the annotation appended to a user message when they try to advance
 * to a new topic while the mastery gate is still closed.
 *
 * @param status - The gated topic's {@link GateStatus}.
 *
 * @returns The mastery-gate annotation text for the model.
 *
 * @example
 * For closures at 0.72, the annotation opens with
 * `[MASTERY GATE] Topic 'closures' is at 72% (needs 80%).`.
 */
export function gateAnnotation(status: GateStatus): string {
  return (
    `[MASTERY GATE] Topic '${status.topic}' is at ${pctOf(status.mastery)}% ` +
    `(needs ${pctOf(status.needed)}%). Do NOT advance to a new topic; offer the ` +
    "fastest path to clear the gate (teacher_quiz retrieval round or /teach-back), " +
    "per the pi-teacher skill."
  );
}

/**
 * Heuristically detects whether the learner is asking to advance to new
 * material: a `/teach` command, "next topic", "move on", or "teach me … now".
 *
 * @param text - Raw user message text.
 *
 * @returns `true` when the message reads as a request to advance.
 *
 * @example
 * wantsAdvance("let's move on") returns `true`; wantsAdvance("why?") returns `false`.
 */
export function wantsAdvance(text: string): boolean {
  const lower = text.trim().toLowerCase();
  if (lower.startsWith("/teach")) {
    return true;
  }
  if (lower.includes("next topic") || lower.includes("move on")) {
    return true;
  }
  return lower.includes("teach me") && lower.includes("now");
}

/** What the agent may edit under a fading gate policy. */
export type EditScope = "everything" | "outside-learner-files" | "learning-area-only";

/** Fading/scaffolding policy derived from the learner's level. */
export interface GatePolicy {
  /** Level the policy was derived from. */
  level: DepthLevel;
  /** Edit scope granted to the agent at this level. */
  agentEdits: EditScope;
  /** One-paragraph system-prompt stance for this level. */
  stance: string;
}

/** Fading gate policies keyed by depth level, floor → ceiling. */
const GATE_POLICIES: Record<DepthLevel, GatePolicy> = {
  novice: {
    level: "novice",
    agentEdits: "everything",
    stance:
      "Worked-example stance: the agent writes the code and narrates every move, " +
      "thinking aloud so each decision is visible, and pauses after each step with " +
      "a self-explanation prompt so the learner restates why the step works before " +
      "the next one.",
  },
  apprentice: {
    level: "apprentice",
    agentEdits: "outside-learner-files",
    stance:
      "Completion stance: the agent builds the scaffolding and the tests, leaving " +
      "designated holes for the learner to fill; whenever it scaffolds, the agent " +
      "must call mark_learner_files so the fading gate knows which files belong to " +
      "the learner.",
  },
  practitioner: {
    level: "practitioner",
    agentEdits: "learning-area-only",
    stance:
      "Review stance: the agent reviews the learner's work and runs the tests, " +
      "pointing at problems instead of fixing them, and does not write the " +
      "learner's source — the learner types every production line.",
  },
  expert: {
    level: "expert",
    agentEdits: "learning-area-only",
    stance:
      "Transfer stance: the agent answers questions with counter-questions, probes " +
      "edge cases and adjacent problems, and offers minimal help so the learner " +
      "exercises independent judgment.",
  },
};

/**
 * Derives the fading gate policy for a depth level.
 *
 * @param level - The learner's current depth level.
 *
 * @returns The {@link GatePolicy} for that level.
 *
 * @example
 * deriveGatePolicy("novice").agentEdits returns `"everything"`.
 */
export function deriveGatePolicy(level: DepthLevel): GatePolicy {
  return GATE_POLICIES[level];
}

/** Workspace areas that must always stay writable for lessons and records. */
const ALWAYS_WRITABLE = ["learning", ".pi-teacher"];

function relativize(path: string, root: string): string {
  const withoutRoot = path.startsWith(root) ? path.slice(root.length) : path;
  return withoutRoot.replace(/^(?:\.\/|\/)+/u, "");
}

function covers(entry: string, target: string): boolean {
  return target === entry || target.startsWith(`${entry}/`);
}

/**
 * Decides whether the fading gate should block an agent edit to a path.
 *
 * The learning area (`learning/`, `.pi-teacher/`) is never blocked so lessons
 * and records stay writable. Otherwise "everything" never blocks,
 * "outside-learner-files" blocks paths covered by a learner file entry (a
 * directory entry covers its children), and "learning-area-only" blocks all
 * remaining paths.
 *
 * @param opts - The policy, the candidate path, the learner-owned file list,
 * and the workspace root used to normalize paths.
 *
 * @returns `true` when the edit must be blocked.
 *
 * @example
 * Under the apprentice policy with learnerFiles `["src/app.ts"]`,
 * shouldBlockEdit for "/proj/src/app.ts" returns `true`.
 */
export function shouldBlockEdit(opts: {
  policy: GatePolicy;
  path: string;
  learnerFiles: string[];
  root: string;
}): boolean {
  const relative = relativize(opts.path, opts.root);
  const isProtected = ALWAYS_WRITABLE.some((area) => covers(area, relative));
  if (isProtected || opts.policy.agentEdits === "everything") {
    return false;
  }
  if (opts.policy.agentEdits === "outside-learner-files") {
    return opts.learnerFiles.some((file) => covers(relativize(file, opts.root), relative));
  }
  return true;
}

/**
 * Builds the pedagogical redirect shown to the model when an edit is blocked.
 *
 * @param opts - The active policy and the path whose edit was blocked.
 *
 * @returns The redirect text the model sees instead of the edit result.
 *
 * @example
 * For the apprentice policy and "src/app.ts", the reason opens with
 * `Fading gate (apprentice): src/app.ts is the learner's to write.`.
 */
export function blockReason(opts: { policy: GatePolicy; path: string }): string {
  return (
    `Fading gate (${opts.policy.level}): ${opts.path} is the learner's to write. ` +
    "Do not edit it — instead describe the next small step and let the learner type it."
  );
}
