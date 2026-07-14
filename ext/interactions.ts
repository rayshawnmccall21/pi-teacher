/**
 * Slash commands and keyboard shortcuts for pi-teacher.
 *
 * `/coach` + f6 (coaching principle), f7 (learner report), `/review` + f8
 * (spaced-repetition loop over .pi-teacher/deck.json), `/teach-back` (Pip
 * the protege student), `/socratic`, `/evidence`, and `/teacher`.
 */

import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";
import {
  PROTEGE_MAX_TURNS,
  addEvidence,
  buildMisconceptionPrompt,
  buildStudentPrompt,
  calibrationBins,
  calibrationLines,
  dueCards,
  dueSummary,
  evidenceDigest,
  gradeToGain,
  maybePromote,
  parseGrade,
  parseMisconception,
  protegeSummary,
  recordProgress,
  recordReview,
  shouldInjectMisconception,
  type ProtegeTurn,
  type ReviewGrade,
} from "../src/index.js";
import { buildGraderPrompt as buildTeachBackGraderPrompt } from "../src/protege.js";
import { sideChannel } from "./llm.js";
import { ensureLoaded, saveDeck, saveEvidence, saveProfile, type TeacherState } from "./state.js";
import { buildReport, refreshWidgets } from "./widgets.js";

/** Coaching principle shown by the `/coach` command and the f6 shortcut. */
const COACH_TIP = "Mission first. One lesson, one win. Build storage strength.";

/** Longest card back shown in the review grade selector title. */
const BACK_PREVIEW_CHARS = 300;

/** Teach-back score at or above which the evidence entry counts as correct. */
const TEACH_BACK_PASS = 0.6;

/** Review grade labels, in the order shown to the learner. */
const GRADE_LABELS: readonly { label: string; grade: ReviewGrade }[] = [
  { label: "again — forgot", grade: "again" },
  { label: "hard — barely", grade: "hard" },
  { label: "good — recalled", grade: "good" },
  { label: "easy — instant", grade: "easy" },
];

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function mapGrade(label: string): ReviewGrade | null {
  return GRADE_LABELS.find((entry) => entry.label === label)?.grade ?? null;
}

/** Runs the spaced-repetition review loop over the due cards. */
async function runReview(ctx: ExtensionContext, state: TeacherState): Promise<void> {
  ensureLoaded(state, ctx.cwd);
  if (!ctx.hasUI) {
    return;
  }
  const due = dueCards(state.deck, new Date());
  if (due.length === 0) {
    const summary = dueSummary(state.deck, new Date());
    ctx.ui.notify(`No cards due. Next: ${summary.next ?? "nothing scheduled"}`, "info");
    return;
  }
  let reviewed = 0;
  for (const [index, card] of due.entries()) {
    const reveal = await ctx.ui.confirm(
      `Review ${String(index + 1)}/${String(due.length)} — ${card.front}`,
      "Reveal the answer?",
    );
    if (!reveal) {
      break;
    }
    const choice = await ctx.ui.select(
      truncate(card.back, BACK_PREVIEW_CHARS),
      GRADE_LABELS.map((entry) => entry.label),
    );
    const grade = choice === undefined ? null : mapGrade(choice);
    if (grade === null) {
      break;
    }
    state.deck = recordReview({ deck: state.deck, card, grade, now: new Date() });
    saveDeck(state);
    reviewed += 1;
  }
  const after = dueSummary(state.deck, new Date());
  ctx.ui.notify(`Reviewed ${String(reviewed)} cards. Due now: ${String(after.due)}.`, "info");
  refreshWidgets(ctx, state);
}

/** Renders a teach-back transcript as dialogue for the side-channel student. */
function renderDialogue(transcript: ProtegeTurn[]): string {
  const lines = transcript.map(
    (turn) => `${turn.speaker === "learner" ? "LEARNER" : "PIP"}: ${turn.text}`,
  );
  return [...lines, "Reply as Pip."].join("\n");
}

/** Generates the injected misconception claim for a teach-back turn, if any. */
async function misconceptionClaim(
  ctx: ExtensionContext,
  state: TeacherState,
  opts: { topic: string; turnIndex: number },
): Promise<string | undefined> {
  if (!shouldInjectMisconception({ turnIndex: opts.turnIndex, level: state.profile.level })) {
    return undefined;
  }
  const raw = await sideChannel(
    ctx,
    buildMisconceptionPrompt(opts.topic),
    "Generate the misconception now.",
  );
  return raw === null ? undefined : (parseMisconception(raw)?.claim ?? undefined);
}

/** Collects the teach-back transcript: learner explains, Pip replies. */
async function collectTranscript(
  ctx: ExtensionContext,
  state: TeacherState,
  topic: string,
): Promise<ProtegeTurn[]> {
  const transcript: ProtegeTurn[] = [];
  for (let turn = 0; turn < PROTEGE_MAX_TURNS; turn += 1) {
    const answer = await ctx.ui.editor(
      `Explain to Pip (turn ${String(turn + 1)}/${String(PROTEGE_MAX_TURNS)}, Esc to finish)`,
      "",
    );
    if (answer === undefined || answer.trim() === "") {
      break;
    }
    transcript.push({ speaker: "learner", text: answer });
    const injectClaim = await misconceptionClaim(ctx, state, { topic, turnIndex: turn });
    const reply = await sideChannel(
      ctx,
      buildStudentPrompt({ topic, ...(injectClaim !== undefined ? { injectClaim } : {}) }),
      renderDialogue(transcript),
    );
    if (reply === null) {
      ctx.ui.notify("Pip is unavailable (no side-channel model)", "warning");
      break;
    }
    transcript.push({ speaker: "student", text: reply });
    ctx.ui.notify(`Pip: ${reply}`, "info");
  }
  return transcript;
}

/** Grades a finished teach-back and records the results. */
async function gradeTeachBack(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  state: TeacherState,
  opts: { topic: string; transcript: ProtegeTurn[] },
): Promise<void> {
  const raw = await sideChannel(
    ctx,
    buildTeachBackGraderPrompt({ topic: opts.topic, transcript: opts.transcript }),
    "Grade now.",
  );
  const grade = parseGrade(raw ?? "");
  if (grade === null) {
    ctx.ui.notify("Grading unavailable", "warning");
    return;
  }
  const slug = opts.topic.trim().toLowerCase();
  const at = new Date().toISOString();
  recordProgress(state.profile, slug, gradeToGain(grade));
  maybePromote(state.profile);
  state.evidence = addEvidence(state.evidence, {
    topic: slug,
    kind: "teach-back",
    correct: grade.score >= TEACH_BACK_PASS,
    at,
  });
  state.outcomes.push({ topic: slug, success: grade.score, at });
  saveProfile(state);
  saveEvidence(state);
  refreshWidgets(ctx, state);
  pi.sendUserMessage(protegeSummary({ topic: opts.topic, grade }), { deliverAs: "followUp" });
}

/** Runs the full /teach-back protege session. */
async function runTeachBack(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  state: TeacherState,
  args: string,
): Promise<void> {
  ensureLoaded(state, ctx.cwd);
  if (!ctx.hasUI) {
    return;
  }
  const given = args.trim();
  const topic = given !== "" ? given : await ctx.ui.input("Teach back which topic?");
  if (topic === undefined || topic.trim() === "") {
    return;
  }
  ctx.ui.notify(
    `Pip: I heard you've been learning ${topic} — explain it to me like I'm brand new?`,
    "info",
  );
  const transcript = await collectTranscript(ctx, state, topic);
  if (!transcript.some((turn) => turn.speaker === "learner")) {
    return;
  }
  await gradeTeachBack(pi, ctx, state, { topic, transcript });
}

/** Handles /socratic [on|off|status]. */
function handleSocratic(ctx: ExtensionContext, state: TeacherState, args: string): void {
  ensureLoaded(state, ctx.cwd);
  const arg = args.trim().toLowerCase();
  if (arg === "on") {
    state.socratic = true;
  } else if (arg === "off") {
    state.socratic = false;
  } else if (arg !== "status") {
    state.socratic = !state.socratic;
  }
  saveProfile(state);
  if (ctx.hasUI) {
    ctx.ui.notify(
      `Socratic mode: ${state.socratic ? "ON — one question per turn" : "OFF"}`,
      "info",
    );
  }
}

/** Handles /evidence. */
function handleEvidence(ctx: ExtensionContext, state: TeacherState): void {
  ensureLoaded(state, ctx.cwd);
  if (!ctx.hasUI) {
    return;
  }
  const entries = state.evidence.entries;
  if (entries.length === 0) {
    ctx.ui.notify("No evidence yet — run a quiz.", "info");
    return;
  }
  const lines = [...evidenceDigest({ entries }), ...calibrationLines(calibrationBins(entries))];
  ctx.ui.notify(lines.join("\n"), "info");
}

/** Handles /teacher [on|off|stats]. */
function handleTeacher(ctx: ExtensionContext, state: TeacherState, args: string): void {
  ensureLoaded(state, ctx.cwd);
  const arg = args.trim().toLowerCase();
  if (arg === "on" || arg === "off") {
    state.teachingMode = arg === "on";
    saveProfile(state);
    refreshWidgets(ctx, state);
    if (ctx.hasUI) {
      ctx.ui.notify(`Teaching mode: ${state.teachingMode ? "ON" : "OFF"}`, "info");
    }
    return;
  }
  if (!ctx.hasUI) {
    return;
  }
  if (arg === "stats") {
    ctx.ui.notify(buildReport(state), "info");
    return;
  }
  const due = dueSummary(state.deck, new Date());
  ctx.ui.notify(
    [
      `Teaching mode: ${state.teachingMode ? "ON" : "OFF"}`,
      `Level: ${state.profile.level} · topics: ${String(Object.keys(state.profile.topics).length)}`,
      `Review debt: ${String(due.due)} due`,
      `Socratic: ${state.socratic ? "ON" : "OFF"}`,
    ].join("\n"),
    "info",
  );
}

/** Registers all pi-teacher commands and shortcuts. */
export function registerInteractions(pi: ExtensionAPI, state: TeacherState): void {
  pi.registerCommand("coach", {
    description: "Show a one-line coaching principle to guide the next turn.",
    handler: (_args, ctx) => {
      if (ctx.hasUI) {
        ctx.ui.notify(COACH_TIP, "info");
      }
      return Promise.resolve();
    },
  });

  pi.registerCommand("review", {
    description: "Review due spaced-repetition cards from .pi-teacher/deck.json.",
    handler: async (_args, ctx) => runReview(ctx, state),
  });

  pi.registerCommand("teach-back", {
    description: "Teach a topic to Pip, a simulated novice; graded and handed to the tutor.",
    handler: async (args, ctx) => runTeachBack(pi, ctx, state, args),
  });

  pi.registerCommand("socratic", {
    description: "Toggle the enforced one-question Socratic contract (on|off|status).",
    handler: (args, ctx) => {
      handleSocratic(ctx, state, args);
      return Promise.resolve();
    },
  });

  pi.registerCommand("evidence", {
    description: "Show the evidence ledger digest and confidence calibration.",
    handler: (_args, ctx) => {
      handleEvidence(ctx, state);
      return Promise.resolve();
    },
  });

  pi.registerCommand("teacher", {
    description: "Toggle teaching mode or show stats (on|off|stats).",
    handler: (args, ctx) => {
      handleTeacher(ctx, state, args);
      return Promise.resolve();
    },
  });

  pi.registerShortcut("f6", {
    description: "Teacher: show a coaching principle.",
    handler: (ctx) => {
      if (ctx.hasUI) {
        ctx.ui.notify(COACH_TIP, "info");
      }
    },
  });

  pi.registerShortcut("f7", {
    description: "Teacher: show the learner report.",
    handler: (ctx) => {
      ensureLoaded(state, ctx.cwd);
      if (ctx.hasUI) {
        ctx.ui.notify(buildReport(state), "info");
      }
    },
  });

  pi.registerShortcut("f8", {
    description: "Teacher: review due spaced-repetition cards.",
    handler: async (ctx) => runReview(ctx, state),
  });
}
