/**
 * LLM-callable tool registrations for pi-teacher.
 *
 * Thin adapters over the pure engine in `src/`: each tool validates with a
 * TypeBox schema, reads/writes only the locations named in `src/paths.ts`
 * (learning/ for human artifacts, .pi-teacher/ for machine state), and
 * persists through `ext/state.ts` after every mutation.
 */

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { StringEnum } from "@mariozechner/pi-ai";
import type {
  AgentToolResult,
  ExtensionAPI,
  ExtensionContext,
} from "@mariozechner/pi-coding-agent";
import { Type, type Static } from "typebox";
import {
  LEVEL_ORDER,
  addCard,
  addEvidence,
  buildExplanation,
  dueSummary,
  gainFromQuiz,
  gateAnnotation,
  gateStatus,
  gradeMcq,
  maybePromote,
  newCardState,
  nextArtifactName,
  parseRecallGrade,
  pctOf,
  quizScore,
  recallResult,
  recordProgress,
  renderLadder,
  renderRecord,
  slugify,
  summariseQuiz,
  workspacePaths,
  type Card,
  type ItemResult,
  type QuizItem,
} from "../src/index.js";
import {
  buildFlashcards,
  buildLessonHtml,
  buildMatchGame,
  buildQuizWidget,
  buildSim,
  sharedLessonCss,
  wrapStandalonePage,
  type FlashcardOptions,
  type LessonOptions,
  type MatchGameOptions,
  type QuizWidgetOptions,
  type SimTemplateOptions,
  type WidgetSpec,
} from "../src/interactive-index.js";
import { buildGraderPrompt as buildRecallGraderPrompt } from "../src/quiz.js";
import { checkReturnText } from "../src/socratic.js";
import { acquireDialog, confirmGuarded, releaseDialog } from "./dialog.js";
import { sideChannel } from "./llm.js";
import { ensureLoaded, saveDeck, saveEvidence, saveProfile, type TeacherState } from "./state.js";
import { buildReport, refreshWidgets } from "./widgets.js";

/** Mastery gain equal to one fully successful outcome (normalises `gain` to success). */
const GAIN_UNIT = 0.2;

/** Maximum items accepted per teacher_quiz call. */
const MAX_QUIZ_ITEMS = 5;

/** Confidence options shown before grading each quiz item. */
const CONFIDENCE_CHOICES = ["1 — guessing", "2", "3", "4", "5 — certain"];

/** Wraps plain text as a detail-less tool result. */
function textResult(text: string): AgentToolResult<null> {
  return { content: [{ type: "text", text }], details: null };
}

function nowIso(): string {
  return new Date().toISOString();
}

const explainParams = Type.Object({
  concept: Type.String({ description: "The concept to explain." }),
  level: Type.Optional(
    StringEnum(LEVEL_ORDER, {
      description: "Depth level for the session overlay. Defaults to novice.",
    }),
  ),
});

const progressParams = Type.Object({
  topic: Type.String({ description: "Topic slug being studied." }),
  gain: Type.Number({ description: "Mastery delta to add, e.g. 0.15.", minimum: 0, maximum: 1 }),
});

const quizOptionSchema = Type.Object({
  label: Type.String({ description: "Answer text shown to the learner." }),
  whyWrong: Type.Optional(
    Type.String({ description: "Process-level explanation if this distractor is chosen." }),
  ),
});

const quizItemSchema = Type.Object({
  id: Type.String({ description: "Stable item id within the quiz." }),
  type: StringEnum(["mcq", "recall"] as const, { description: "Question format." }),
  question: Type.String({ description: "The question posed to the learner." }),
  options: Type.Optional(
    Type.Array(quizOptionSchema, { description: "Answer choices (mcq only)." }),
  ),
  correctIndex: Type.Optional(
    Type.Number({ description: "Index of the correct option (mcq only)." }),
  ),
  expectedPoints: Type.Optional(
    Type.Array(Type.String(), { description: "Rubric points a recall answer is graded against." }),
  ),
  processHint: Type.String({ description: "Mechanism-level explanation shown after answering." }),
});

const quizParams = Type.Object({
  topic: Type.String({ description: "Topic slug the quiz gathers evidence for." }),
  items: Type.Array(quizItemSchema, {
    description: `Quiz items (max ${String(MAX_QUIZ_ITEMS)}; mcq needs options+correctIndex, recall needs expectedPoints).`,
    maxItems: MAX_QUIZ_ITEMS,
  }),
});

/** Converts a validated schema item into a QuizItem (exact-optional safe). */
function toQuizItem(raw: Static<typeof quizItemSchema>): QuizItem {
  return {
    id: raw.id,
    type: raw.type,
    question: raw.question,
    processHint: raw.processHint,
    ...(raw.options !== undefined
      ? {
          options: raw.options.map((option) => ({
            label: option.label,
            ...(option.whyWrong !== undefined ? { whyWrong: option.whyWrong } : {}),
          })),
        }
      : {}),
    ...(raw.correctIndex !== undefined ? { correctIndex: raw.correctIndex } : {}),
    ...(raw.expectedPoints !== undefined ? { expectedPoints: raw.expectedPoints } : {}),
  };
}

/** Asks the 1–5 confidence question; undefined when dismissed or unparsable. */
async function askConfidence(ctx: ExtensionContext): Promise<number | undefined> {
  const choice = await ctx.ui.select("How confident are you?", CONFIDENCE_CHOICES);
  if (choice === undefined) {
    return undefined;
  }
  const value = Number.parseInt(choice, 10);
  return Number.isNaN(value) ? undefined : value;
}

/** Offline fallback grade: correct when the answer covers ≥ half the expected points. */
function fallbackRecallResult(item: QuizItem, answer: string): ItemResult {
  const points = item.expectedPoints ?? [];
  const lower = answer.toLowerCase();
  const hits = points.filter((point) => lower.includes(point.toLowerCase())).length;
  const correct = points.length > 0 && hits >= points.length / 2;
  return { itemId: item.id, correct, feedback: `${item.processHint} (grader offline)` };
}

/** Grades a free-recall answer via the side-channel LLM, falling back offline. */
async function gradeRecall(
  ctx: ExtensionContext,
  item: QuizItem,
  answer: string,
): Promise<ItemResult> {
  const raw = await sideChannel(ctx, buildRecallGraderPrompt(item), answer);
  const grade = raw === null ? null : parseRecallGrade(raw);
  return grade === null ? fallbackRecallResult(item, answer) : recallResult({ item, grade });
}

/** Runs one interactive quiz item: ask, capture confidence, grade, notify. */
async function runQuizItem(ctx: ExtensionContext, item: QuizItem): Promise<ItemResult> {
  const answer =
    item.type === "mcq"
      ? await ctx.ui.select(
          item.question,
          (item.options ?? []).map((option) => option.label),
        )
      : await ctx.ui.input(item.question);
  if (answer === undefined) {
    const skipped: ItemResult = { itemId: item.id, correct: false, feedback: "skipped" };
    ctx.ui.notify(`✗ ${item.id}: skipped — ${item.processHint}`, "warning");
    return skipped;
  }
  const confidence = await askConfidence(ctx);
  const base =
    item.type === "mcq"
      ? gradeMcq(
          item,
          (item.options ?? []).findIndex((option) => option.label === answer),
        )
      : await gradeRecall(ctx, item, answer);
  const result: ItemResult = {
    ...base,
    ...(confidence !== undefined ? { confidence } : {}),
  };
  ctx.ui.notify(
    `${result.correct ? "✓ correct" : "✗ incorrect"} — ${result.feedback}`,
    result.correct ? "info" : "warning",
  );
  return result;
}

/** Records quiz results into profile, outcomes, and evidence; saves everything. */
function recordQuizSession(
  state: TeacherState,
  topic: string,
  items: QuizItem[],
  results: ItemResult[],
): void {
  const slug = topic.trim().toLowerCase();
  const score = quizScore(results);
  for (const [index, result] of results.entries()) {
    const item = items[index];
    state.evidence = addEvidence(state.evidence, {
      topic: slug,
      kind: item !== undefined && item.type === "recall" ? "recall" : "quiz",
      correct: result.correct,
      ...(result.confidence !== undefined ? { confidence: result.confidence } : {}),
      at: nowIso(),
    });
  }
  recordProgress(state.profile, slug, gainFromQuiz(score));
  maybePromote(state.profile);
  state.outcomes.push({ topic: slug, success: score, at: nowIso() });
  saveProfile(state);
  saveEvidence(state);
}

const reportParams = Type.Object({});

/** Registers teacher_explain, teacher_progress, and teacher_report. */
function registerCoreTools(pi: ExtensionAPI, state: TeacherState): void {
  pi.registerTool<typeof explainParams, null>({
    name: "teacher_explain",
    label: "Teaching Brief",
    description:
      "Builds a short pi-teacher lesson brief that extends the core skill. Reads nothing; writes nothing — output guides lessons under learning/.",
    parameters: explainParams,
    execute(_toolCallId, params) {
      const brief = buildExplanation(params.concept, params.level ?? "novice");
      return Promise.resolve(textResult(brief));
    },
  });

  pi.registerTool<typeof progressParams, null>({
    name: "teacher_progress",
    label: "Record Progress",
    description:
      "Records a mastery gain for a topic on the single learner profile. Writes .pi-teacher/profile.json; durable records belong in learning/learning-records/.",
    parameters: progressParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      ensureLoaded(state, ctx.cwd);
      const slug = params.topic.trim().toLowerCase();
      recordProgress(state.profile, slug, params.gain);
      maybePromote(state.profile);
      state.outcomes.push({
        topic: slug,
        success: Math.min(params.gain / GAIN_UNIT, 1),
        at: nowIso(),
      });
      saveProfile(state);
      refreshWidgets(ctx, state);
      const text = [
        ...renderLadder(state.profile),
        "If understanding was demonstrated, write a learning record at learning/learning-records/ (capture_insight).",
      ].join("\n");
      return textResult(text);
    },
  });

  pi.registerTool<typeof reportParams, null>({
    name: "teacher_report",
    label: "Learner Report",
    description:
      "Renders the full learner report: ladder, governor, calibration, review debt. Reads .pi-teacher/{profile,deck,evidence}.json; writes nothing.",
    parameters: reportParams,
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      ensureLoaded(state, ctx.cwd);
      return textResult(buildReport(state));
    },
  });
}

/** Registers the interactive teacher_quiz tool. */
function registerQuizTool(pi: ExtensionAPI, state: TeacherState): void {
  pi.registerTool<typeof quizParams, ItemResult[] | null>({
    name: "teacher_quiz",
    label: "Retrieval Quiz",
    description:
      "Runs an interactive retrieval quiz (mcq + recall) with confidence capture. Writes .pi-teacher/{profile,evidence}.json. Needs interactive UI; otherwise quiz in chat and call teacher_progress.",
    parameters: quizParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      ensureLoaded(state, ctx.cwd);
      if (!ctx.hasUI) {
        return textResult(
          "No interactive UI — ask the questions in chat one at a time instead, then call teacher_progress.",
        );
      }
      const items = params.items.slice(0, MAX_QUIZ_ITEMS).map(toQuizItem);
      const results: ItemResult[] = [];
      acquireDialog(state);
      try {
        for (const item of items) {
          results.push(await runQuizItem(ctx, item));
        }
      } finally {
        releaseDialog(state);
      }
      recordQuizSession(state, params.topic, items, results);
      refreshWidgets(ctx, state);
      return {
        content: [{ type: "text", text: summariseQuiz({ topic: params.topic, results }) }],
        details: results,
      };
    },
  });
}

const checkParams = Type.Object({
  concept: Type.String({ description: "The concept about to be explained." }),
  prompt: Type.Optional(
    Type.String({ description: "Custom question to elicit the learner's best guess." }),
  ),
});

const insightParams = Type.Object({
  title: Type.String({ description: "Short title of what was learned." }),
  insight: Type.String({ description: "1–3 sentence insight, in the learner's own words." }),
  evidence: Type.Optional(Type.String({ description: "How the understanding was demonstrated." })),
});

const cardParams = Type.Object({
  front: Type.String({ description: "Prompt shown to the learner." }),
  back: Type.String({ description: "Expected answer revealed after recall." }),
  sourceFile: Type.String({ description: "Workspace file the card was derived from." }),
  anchor: Type.String({ description: "Term or heading inside the source file." }),
  kind: StringEnum(["glossary", "record", "manual"] as const, {
    description: "Where the card came from.",
  }),
});

const gateParams = Type.Object({
  topic: Type.String({ description: "Topic slug to check against the mastery gate." }),
});

const learnerFilesParams = Type.Object({
  paths: Type.Array(Type.String(), {
    description: "Learner-owned paths (replaces the previous list).",
  }),
});

const diagramParams = Type.Object({
  slug: Type.String({ description: "Filename slug for the diagram." }),
  mermaid: Type.String({ description: "Mermaid source for the diagram." }),
  caption: Type.String({ description: "Caption to place near the diagram in the lesson." }),
});

/** Registers teacher_check and capture_insight. */
function registerGenerationTools(pi: ExtensionAPI, state: TeacherState): void {
  pi.registerTool<typeof checkParams, null>({
    name: "teacher_check",
    label: "Generation Gate",
    description:
      "Captures the learner's best guess BEFORE you explain a concept (generation effect). Reads/writes nothing on disk; call it right before any explanation.",
    parameters: checkParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      ensureLoaded(state, ctx.cwd);
      if (!ctx.hasUI) {
        return textResult(checkReturnText({ concept: params.concept }));
      }
      const attempt = await ctx.ui.input(
        params.prompt ?? "Best guess — what's the mechanism? (Esc to pass)",
      );
      return textResult(
        checkReturnText({
          concept: params.concept,
          ...(attempt !== undefined && attempt.length > 0 ? { attempt } : {}),
        }),
      );
    },
  });

  pi.registerTool<typeof insightParams, null>({
    name: "capture_insight",
    label: "Capture Insight",
    description:
      "Writes a learner-authored learning record to learning/learning-records/ (NNNN-slug.md), letting the learner refine the wording first.",
    parameters: insightParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      ensureLoaded(state, ctx.cwd);
      let refined = params.insight;
      if (ctx.hasUI) {
        const edited = await ctx.ui.editor("Your insight, in your own words", params.insight);
        if (edited === undefined) {
          return textResult("Learner declined.");
        }
        refined = edited;
      }
      const markdown = renderRecord({
        title: params.title,
        insight: refined,
        ...(params.evidence !== undefined ? { evidence: params.evidence } : {}),
      });
      const dir = workspacePaths(ctx.cwd).recordsDir;
      const existing = existsSync(dir) ? readdirSync(dir) : [];
      const name = nextArtifactName({ existing, slug: slugify(params.title), extension: "md" });
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), markdown, "utf8");
      return textResult(`Wrote learning/learning-records/${name}`);
    },
  });
}

/** Builds the stable card id for teacher_card_add, unique per distinct front. */
function cardIdFor(kind: Card["kind"], front: string, _sourceFile: string): string {
  return `${kind}:${slugify(front)}`;
}

/** Registers teacher_card_add, teacher_gate_check, mark_learner_files, teacher_diagram. */
function registerWorkspaceTools(pi: ExtensionAPI, state: TeacherState): void {
  pi.registerTool<typeof cardParams, null>({
    name: "teacher_card_add",
    label: "Add Review Card",
    description:
      "Adds one retrieval card to the spaced-repetition deck after learner consent. Writes .pi-teacher/deck.json; the card cites its source file under learning/.",
    parameters: cardParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      ensureLoaded(state, ctx.cwd);
      if (ctx.hasUI) {
        const ok = await confirmGuarded({
          state,
          ctx,
          title: "Add to review deck?",
          message: `${params.front}\n→ ${params.back}`,
          fallback: true,
        });
        if (!ok) {
          return textResult("Learner declined the card.");
        }
      }
      const card: Card = {
        id: cardIdFor(params.kind, params.front, params.sourceFile),
        kind: params.kind,
        front: params.front,
        back: params.back,
        source: { file: params.sourceFile, anchor: params.anchor },
        state: newCardState(new Date()),
      };
      state.deck = addCard({ deck: state.deck, card });
      saveDeck(state);
      const due = dueSummary(state.deck, new Date());
      return textResult(
        `Card added (${card.id}). Due now: ${String(due.due)}, next: ${due.next ?? "nothing scheduled"}.`,
      );
    },
  });

  pi.registerTool<typeof gateParams, null>({
    name: "teacher_gate_check",
    label: "Mastery Gate",
    description:
      "Checks a topic against the 80% mastery gate before advancing. Reads .pi-teacher/profile.json; writes nothing.",
    parameters: gateParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      ensureLoaded(state, ctx.cwd);
      const status = gateStatus(state.profile, params.topic);
      return textResult(
        status.mastered
          ? `Gate clear: ${status.topic} at ${pctOf(status.mastery)}% — advancing is fine.`
          : gateAnnotation(status),
      );
    },
  });

  pi.registerTool<typeof learnerFilesParams, null>({
    name: "mark_learner_files",
    label: "Mark Learner Files",
    description:
      "Declares the files the learner owns (replaces the list). Writes .pi-teacher/profile.json; the fading gate then blocks agent edits to them.",
    parameters: learnerFilesParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      ensureLoaded(state, ctx.cwd);
      state.learnerFiles = [...params.paths];
      saveProfile(state);
      return textResult(
        `Learner-owned (agent must NOT edit; fading gate enforces): ${params.paths.join(", ")}`,
      );
    },
  });

  pi.registerTool<typeof diagramParams, null>({
    name: "teacher_diagram",
    label: "Lesson Diagram",
    description:
      "Saves a mermaid diagram to learning/assets/diagrams/<slug>.mmd and returns instructions to embed it in a lesson HTML (dual coding).",
    parameters: diagramParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      ensureLoaded(state, ctx.cwd);
      const dir = join(workspacePaths(ctx.cwd).assetsDir, "diagrams");
      mkdirSync(dir, { recursive: true });
      const name = `${slugify(params.slug)}.mmd`;
      writeFileSync(join(dir, name), `${params.mermaid.trim()}\n`, "utf8");
      const embed = [
        `Diagram written to learning/assets/diagrams/${name}.`,
        "Dual-code the lesson: embed the diagram in the lesson HTML with",
        `<pre class="mermaid">\n${params.mermaid.trim()}\n</pre>`,
        'and load mermaid once per page with <script type="module">import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs"; mermaid.initialize({startOnLoad:true});</script>.',
        `Place this caption near the diagram: ${params.caption}`,
      ].join("\n");
      return textResult(embed);
    },
  });
}

const lessonParams = Type.Object({
  title: Type.String({ description: "Lesson title, escaped into the document title and heading." }),
  lessonId: Type.String({ description: "Stable lesson id, e.g. 0007-closures." }),
  missionTie: Type.String({ description: "Mission phrase woven into the warm opening banner." }),
  sections: Type.Array(
    Type.Object({
      heading: Type.String({ description: "Step heading shown as the escaped focus target." }),
      html: Type.String({ description: "Trusted tutor-authored body markup for the step." }),
    }),
    { description: "Authored sections rendered as segmented, learner-paced steps." },
  ),
  retrievalCheck: Type.Object(
    {
      question: Type.String({ description: "The generate-before-reveal check question." }),
      choices: Type.Array(Type.String(), { description: "The answer options, similar length." }),
      answer: Type.Number({ description: "Zero-based index of the correct choice." }),
      why: Type.String({ description: "Response-specific explanation revealed as feedback." }),
    },
    { description: "The single generate-before-reveal retrieval check for the lesson." },
  ),
  primarySourceLabel: Type.String({ description: "Label for the single most-trusted source." }),
  primarySourceUrl: Type.String({ description: "URL of the single most-trusted source." }),
  relatedLinks: Type.Array(
    Type.Object({
      label: Type.String({ description: "Anchor text for the related link." }),
      href: Type.String({ description: "Href target for the related link." }),
    }),
    { description: "Cross-links to related lessons and reference documents." },
  ),
  widgetsJson: Type.Optional(
    Type.String({ description: "Optional JSON array of WidgetSpec objects to embed." }),
  ),
});

const gameParams = Type.Object({
  kind: StringEnum(["quiz", "match", "flashcards", "sim"] as const, {
    description: "Which interactive game to build.",
  }),
  title: Type.String({ description: "Page title, escaped into the standalone document." }),
  dataJson: Type.String({
    description:
      'JSON for the chosen kind. quiz: {"widgetId","mcq":[{"question","choices":[...],"answer":<index>,"why"}],"recall":[{"question","acceptable":[...],"modelAnswer","why"}]} (at least one mcq or recall item). match: {"widgetId","pairs":[{"term","definition","why"},...]} (≥2 pairs). flashcards: {"widgetId","cards":[{"front","back"},...]}. sim: {"widgetId","params":[{"name","label","min","max","step","value"}],"predictPrompt","computeExpr"}.',
  }),
  destination: StringEnum(["lesson", "asset"] as const, {
    description: "Where to write the page: learning/lessons/ or learning/assets/games/.",
  }),
});

/** The four supported interactive widget kinds. */
const WIDGET_KINDS = ["quiz", "match", "flashcards", "sim"] as const;

/** Narrows an unknown value to a plain, non-null object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Narrows a value to a WidgetSpec kind string. */
function isWidgetKind(value: unknown): value is WidgetSpec["kind"] {
  return typeof value === "string" && WIDGET_KINDS.some((kind) => kind === value);
}

/** Validates one parsed entry as a WidgetSpec (string kind + object data). */
function toWidgetSpec(entry: unknown): WidgetSpec | null {
  if (!isRecord(entry) || !isWidgetKind(entry["kind"]) || !isRecord(entry["data"])) {
    return null;
  }
  const kind = entry["kind"];
  const data = entry["data"];
  switch (kind) {
    case "quiz": {
      return { kind, data: coerceQuiz(data) };
    }
    case "match": {
      return { kind, data: coerceMatch(data) };
    }
    case "flashcards": {
      return { kind, data: coerceFlash(data) };
    }
    case "sim": {
      return { kind, data: coerceSim(data) };
    }
  }
}

/** Parses a widgets JSON string into WidgetSpec[], or an error string. */
function parseWidgets(json: string): WidgetSpec[] | string {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return "widgetsJson was not valid JSON — nothing was written.";
  }
  if (!Array.isArray(raw)) {
    return "widgetsJson must be a JSON array of widget specs — nothing was written.";
  }
  const specs: WidgetSpec[] = [];
  for (const entry of raw) {
    const spec = toWidgetSpec(entry);
    if (spec === null) {
      return "A widget spec was invalid (needs a kind of quiz|match|flashcards|sim and a data object) — nothing was written.";
    }
    specs.push(spec);
  }
  return specs;
}

/** Builds LessonOptions from the validated lesson params. */
function toLessonOptions(
  params: Static<typeof lessonParams>,
  widgets: WidgetSpec[],
): LessonOptions {
  return {
    lessonId: params.lessonId,
    title: params.title,
    missionTie: params.missionTie,
    sections: params.sections.map((section) => ({ heading: section.heading, html: section.html })),
    retrievalCheck: {
      question: params.retrievalCheck.question,
      choices: [...params.retrievalCheck.choices],
      answer: params.retrievalCheck.answer,
      why: params.retrievalCheck.why,
    },
    primarySource: { label: params.primarySourceLabel, url: params.primarySourceUrl },
    relatedLinks: params.relatedLinks.map((link) => ({ label: link.label, href: link.href })),
    ...(widgets.length > 0 ? { widgets } : {}),
  };
}

/** Ensures learning/assets/lesson.css exists, writing it once. */
function ensureLessonCss(assetsDir: string): void {
  mkdirSync(assetsDir, { recursive: true });
  const cssPath = join(assetsDir, "lesson.css");
  if (!existsSync(cssPath)) {
    writeFileSync(cssPath, sharedLessonCss(), "utf8");
  }
}

/** Registers the teacher_lesson interactive-lesson authoring tool. */
function registerLessonTool(pi: ExtensionAPI, state: TeacherState): void {
  pi.registerTool<typeof lessonParams, null>({
    name: "teacher_lesson",
    label: "Interactive Lesson",
    description:
      "Writes a self-contained interactive lesson (segmented steps + retrieval check + optional quiz/match/flashcards/sim widgets) to learning/lessons/NNNN-slug.html and ensures learning/assets/lesson.css exists. Extends the Matt Pocock lesson contract.",
    parameters: lessonParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      ensureLoaded(state, ctx.cwd);
      const paths = workspacePaths(ctx.cwd);
      ensureLessonCss(paths.assetsDir);
      const parsed = params.widgetsJson === undefined ? [] : parseWidgets(params.widgetsJson);
      if (typeof parsed === "string") {
        return textResult(parsed);
      }
      let html: string;
      try {
        html = buildLessonHtml(toLessonOptions(params, parsed));
      } catch {
        return textResult(
          "A sim widget had an unsafe computeExpr and was rejected — nothing was written.",
        );
      }
      const existing = existsSync(paths.lessonsDir) ? readdirSync(paths.lessonsDir) : [];
      const name = nextArtifactName({ existing, slug: slugify(params.title), extension: "html" });
      mkdirSync(paths.lessonsDir, { recursive: true });
      writeFileSync(join(paths.lessonsDir, name), html, "utf8");
      return textResult(
        `Wrote learning/lessons/${name} (links ../assets/lesson.css). Open it for the learner with a CLI command and remind them to ask followups.`,
      );
    },
  });
}

/** Narrows an unknown to a string array. */
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** Coerces parsed data into QuizWidgetOptions with defaulted fields. */
function coerceQuiz(data: Record<string, unknown>): QuizWidgetOptions {
  const mcq = Array.isArray(data["mcq"]) ? data["mcq"] : [];
  const items: QuizWidgetOptions["mcq"] = mcq.filter(isRecord).map((raw) => ({
    question: typeof raw["question"] === "string" ? raw["question"] : "",
    choices: isStringArray(raw["choices"]) ? raw["choices"] : [],
    answer: typeof raw["answer"] === "number" ? raw["answer"] : 0,
    why: typeof raw["why"] === "string" ? raw["why"] : "",
  }));
  return { widgetId: stringField(data, "widgetId", "quiz"), mcq: items };
}

/** Coerces parsed data into MatchGameOptions. */
function coerceMatch(data: Record<string, unknown>): MatchGameOptions {
  const pairs = Array.isArray(data["pairs"]) ? data["pairs"] : [];
  const items: MatchGameOptions["pairs"] = pairs.filter(isRecord).map((raw) => ({
    term: typeof raw["term"] === "string" ? raw["term"] : "",
    definition: typeof raw["definition"] === "string" ? raw["definition"] : "",
    why: typeof raw["why"] === "string" ? raw["why"] : "",
  }));
  return { widgetId: stringField(data, "widgetId", "match"), pairs: items };
}

/** Coerces parsed data into FlashcardOptions. */
function coerceFlash(data: Record<string, unknown>): FlashcardOptions {
  const cards = Array.isArray(data["cards"]) ? data["cards"] : [];
  const items: FlashcardOptions["cards"] = cards.filter(isRecord).map((raw) => ({
    front: typeof raw["front"] === "string" ? raw["front"] : "",
    back: typeof raw["back"] === "string" ? raw["back"] : "",
  }));
  return { widgetId: stringField(data, "widgetId", "flash"), cards: items };
}

/** Coerces parsed data into SimTemplateOptions. */
function coerceSim(data: Record<string, unknown>): SimTemplateOptions {
  const params = Array.isArray(data["params"]) ? data["params"] : [];
  const items: SimTemplateOptions["params"] = params.filter(isRecord).map((raw) => ({
    name: typeof raw["name"] === "string" ? raw["name"] : "",
    label: typeof raw["label"] === "string" ? raw["label"] : "",
    min: numberField(raw, "min", 0),
    max: numberField(raw, "max", 1),
    step: numberField(raw, "step", 1),
    value: numberField(raw, "value", 0),
  }));
  return {
    widgetId: stringField(data, "widgetId", "sim"),
    params: items,
    predictPrompt: stringField(data, "predictPrompt", ""),
    computeExpr: stringField(data, "computeExpr", ""),
  };
}

/** Reads a string field with a fallback. */
function stringField(data: Record<string, unknown>, key: string, fallback: string): string {
  const value = data[key];
  return typeof value === "string" ? value : fallback;
}

/** Reads a number field with a fallback. */
function numberField(data: Record<string, unknown>, key: string, fallback: number): number {
  const value = data[key];
  return typeof value === "number" ? value : fallback;
}

/** Minimum term/definition pairs a match game needs to be playable. */
const MIN_MATCH_PAIRS = 2;

/** Example dataJson shapes echoed back when a game payload is invalid. */
const GAME_SCHEMA_HINT: Record<WidgetSpec["kind"], string> = {
  quiz: '{"widgetId":"q1","mcq":[{"question":"...","choices":["a","b","c"],"answer":0,"why":"..."}],"recall":[{"question":"...","acceptable":["..."],"modelAnswer":"...","why":"..."}]}',
  match:
    '{"widgetId":"m1","pairs":[{"term":"...","definition":"...","why":"..."},{"term":"...","definition":"...","why":"..."}]}',
  flashcards: '{"widgetId":"f1","cards":[{"front":"...","back":"..."}]}',
  sim: '{"widgetId":"s1","params":[{"name":"a","label":"A","min":0,"max":10,"step":1,"value":1}],"predictPrompt":"...","computeExpr":"a*x"}',
};

/** Counts valid free-recall items in a coerced quiz payload. */
function recallCount(data: Record<string, unknown>): number {
  return Array.isArray(data["recall"]) ? data["recall"].filter(isRecord).length : 0;
}

/** Returns an error string when the parsed game data lacks required content, else null. */
function validateGameData(kind: WidgetSpec["kind"], data: Record<string, unknown>): string | null {
  const ok =
    kind === "quiz"
      ? coerceQuiz(data).mcq.length > 0 || recallCount(data) > 0
      : kind === "match"
        ? coerceMatch(data).pairs.length >= MIN_MATCH_PAIRS
        : kind === "flashcards"
          ? coerceFlash(data).cards.length > 0
          : coerceSim(data).params.length > 0;
  if (ok) {
    return null;
  }
  return `The ${kind} data had no usable items — nothing was written. Expected shape: ${GAME_SCHEMA_HINT[kind]}`;
}

/** Builds the game fragment for a validated kind + parsed data, or an error. */
function buildGameFragment(kind: WidgetSpec["kind"], data: Record<string, unknown>): string {
  switch (kind) {
    case "quiz": {
      return buildQuizWidget(coerceQuiz(data));
    }
    case "match": {
      return buildMatchGame(coerceMatch(data));
    }
    case "flashcards": {
      return buildFlashcards(coerceFlash(data));
    }
    case "sim": {
      return buildSim(coerceSim(data));
    }
  }
}

/** Writes a standalone game page and returns its result text. */
function writeGamePage(
  cwd: string,
  destination: "lesson" | "asset",
  title: string,
  fullPage: string,
): string {
  const paths = workspacePaths(cwd);
  if (destination === "lesson") {
    const existing = existsSync(paths.lessonsDir) ? readdirSync(paths.lessonsDir) : [];
    const name = nextArtifactName({ existing, slug: slugify(title), extension: "html" });
    mkdirSync(paths.lessonsDir, { recursive: true });
    writeFileSync(join(paths.lessonsDir, name), fullPage, "utf8");
    return `Wrote learning/lessons/${name}. Link it from a lesson or open it for the learner.`;
  }
  const dir = join(paths.assetsDir, "games");
  mkdirSync(dir, { recursive: true });
  const file = `${slugify(title)}.html`;
  writeFileSync(join(dir, file), fullPage, "utf8");
  return `Wrote learning/assets/games/${file}. Link it from a lesson or open it for the learner.`;
}

/** Registers the teacher_game standalone-game authoring tool. */
function registerGameTool(pi: ExtensionAPI, state: TeacherState): void {
  pi.registerTool<typeof gameParams, null>({
    name: "teacher_game",
    label: "Learning Game",
    description:
      "Writes a standalone interactive learning game (quiz | match | flashcards | sim) as a self-contained HTML page under learning/lessons/ or learning/assets/games/. Use to drill retrieval or discrimination.",
    parameters: gameParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      ensureLoaded(state, ctx.cwd);
      let data: unknown;
      try {
        data = JSON.parse(params.dataJson);
      } catch {
        return textResult("dataJson was not valid JSON — nothing was written.");
      }
      if (!isRecord(data)) {
        return textResult(
          "dataJson must be a JSON object for the chosen kind — nothing was written.",
        );
      }
      const invalid = validateGameData(params.kind, data);
      if (invalid !== null) {
        return textResult(invalid);
      }
      let fragment: string;
      try {
        fragment = buildGameFragment(params.kind, data);
      } catch {
        return textResult(
          "The sim data had an unsafe computeExpr and was rejected — nothing was written.",
        );
      }
      const fullPage = wrapStandalonePage({ title: params.title, bodyHtml: fragment });
      return textResult(writeGamePage(ctx.cwd, params.destination, params.title, fullPage));
    },
  });
}

/** Registers the interactive-lesson layer tools. */
function registerLessonTools(pi: ExtensionAPI, state: TeacherState): void {
  registerLessonTool(pi, state);
  registerGameTool(pi, state);
}

/** Registers every pi-teacher tool. */
export function registerTools(pi: ExtensionAPI, state: TeacherState): void {
  registerCoreTools(pi, state);
  registerQuizTool(pi, state);
  registerGenerationTools(pi, state);
  registerWorkspaceTools(pi, state);
  registerLessonTools(pi, state);
}
