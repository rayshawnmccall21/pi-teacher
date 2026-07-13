/**
 * Pi extension entry point for pi-teacher.
 *
 * Thin adapter over the pure engine in `src/`. Registers:
 *   1. teaching tools (`teacher_explain`, `teacher_progress`, `teacher_report`),
 *   2. a `/coach` slash command,
 *   3. keyboard shortcuts (keybindings ship via the extension — Pi packages
 *      have no static keybindings manifest),
 *   4. the adaptive-teacher persona injected at agent start.
 *
 * @packageDocumentation
 */

import { StringEnum } from "@mariozechner/pi-ai";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { Type } from "typebox";
import {
  LEVEL_ORDER,
  buildExplanation,
  maybePromote,
  newProfile,
  pctOf,
  recordProgress,
  summarise,
  type LearnerProfile,
} from "./src/index.js";

/**
 * System-prompt pointer to the core skill.
 *
 * Load-bearing pedagogy lives in `skills/pi-teacher/SKILL.md`, derived from
 * Matt Pocock's `teach` skill. This persona only tells Pi to defer there.
 */
const PERSONA = [
  "When teaching, tutoring, explaining, quizzing, or assessing, use the bundled `pi-teacher` skill as the canonical teaching contract.",
  "That skill stems from Matt Pocock's `teach` workflow: mission first, trusted resources, beautiful short lessons, references, glossary, assets, and learning records.",
  "Extension tools are helpers only; durable teaching state belongs in the workspace files.",
].join("\n");

/** Coaching principle shown by the `/coach` command and shortcuts. */
const COACH_TIP = "Mission first. One lesson, one win. Build storage strength.";

/** In-memory learner profiles, keyed by student id. Ephemeral per session. */
const profiles = new Map<string, LearnerProfile>();

/** Fetches or creates a learner profile. */
function profileFor(id: string): LearnerProfile {
  const existing = profiles.get(id);
  if (existing) {
    return existing;
  }
  const fresh = newProfile(id);
  profiles.set(id, fresh);
  return fresh;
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
  studentId: Type.String({ description: "Learner id." }),
  topic: Type.String({ description: "Topic slug being studied." }),
  gain: Type.Number({ description: "Mastery delta to add, e.g. 0.15.", minimum: 0, maximum: 1 }),
});

const reportParams = Type.Object({
  studentId: Type.String({ description: "Learner id to report on." }),
});

/** Registers the three teaching tools. */
function registerTeacherTools(pi: ExtensionAPI): void {
  pi.registerTool<typeof explainParams, null>({
    name: "teacher_explain",
    label: "Teaching Brief",
    description: "Builds a short pi-teacher lesson brief that extends the core skill.",
    parameters: explainParams,
    execute(_toolCallId, params) {
      const { concept, level } = params;
      const brief = buildExplanation(concept, level ?? "novice");
      return Promise.resolve({ content: [{ type: "text", text: brief }], details: null });
    },
  });

  pi.registerTool<typeof progressParams, null>({
    name: "teacher_progress",
    label: "Record Progress",
    description:
      "Records ephemeral in-session mastery; learning records remain the durable source.",
    parameters: progressParams,
    execute(_toolCallId, params) {
      const { studentId, topic, gain } = params;
      const profile = profileFor(studentId);
      const state = recordProgress(profile, topic, gain);
      const level = maybePromote(profile);
      const text = [
        `Recorded session overlay for ${studentId}/${topic}: ${pctOf(state.mastery)}% mastery (${String(state.attempts)} attempts).`,
        `Session level: ${level}.`,
        "If the learner demonstrated durable understanding, write a learning record using skills/pi-teacher/LEARNING-RECORD-FORMAT.md.",
      ].join("\n");
      return Promise.resolve({ content: [{ type: "text", text }], details: null });
    },
  });

  pi.registerTool<typeof reportParams, null>({
    name: "teacher_report",
    label: "Learner Report",
    description: "Summarises the session overlay; workspace files remain the durable record.",
    parameters: reportParams,
    execute(_toolCallId, params) {
      const { studentId } = params;
      return Promise.resolve({
        content: [{ type: "text", text: summarise(profileFor(studentId)) }],
        details: null,
      });
    },
  });
}

/** Registers the `/coach` command and teacher keyboard shortcuts. */
function registerTeacherInteractions(pi: ExtensionAPI): void {
  pi.registerCommand("coach", {
    description: "Show a one-line coaching principle to guide the next turn.",
    handler: (_args, ctx) => {
      if (ctx.hasUI) {
        ctx.ui.notify(COACH_TIP, "info");
      }
      return Promise.resolve();
    },
  });

  // Keybindings ship via the extension: Pi packages have no static keybindings manifest.
  pi.registerShortcut("f6", {
    description: "Teacher: show a coaching principle.",
    handler: async (ctx) => {
      if (ctx.hasUI) {
        ctx.ui.notify(COACH_TIP, "info");
      }
    },
  });

  pi.registerShortcut("f7", {
    description: "Teacher: report the active learner's progress.",
    handler: async (ctx) => {
      if (!ctx.hasUI) {
        return;
      }
      const last = [...profiles.keys()].pop();
      if (last === undefined) {
        ctx.ui.notify("No active learner yet.", "info");
        return;
      }
      ctx.ui.notify(summarise(profileFor(last)), "info");
    },
  });
}

/** Injects the adaptive-teacher persona at agent start. */
function registerPersona(pi: ExtensionAPI): void {
  pi.on("before_agent_start", (event) => {
    const merged = event.systemPrompt.length > 0 ? `${event.systemPrompt}\n\n${PERSONA}` : PERSONA;
    return { systemPrompt: merged };
  });
}

export default function piTeacher(pi: ExtensionAPI): void {
  registerTeacherTools(pi);
  registerTeacherInteractions(pi);
  registerPersona(pi);
}
