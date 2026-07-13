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

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { Type } from "typebox";
import {
  buildExplanation,
  maybePromote,
  newProfile,
  parseLevel,
  pctOf,
  recordProgress,
  summarise,
  type LearnerProfile,
} from "./src/index.js";

/**
 * System-prompt persona for the adaptive teacher.
 *
 * Load-bearing: primes the agent to probe before explaining, layer depth to
 * the learner's level, and never assume fluency. Grow this as the package
 * evolves its pedagogy.
 */
const PERSONA = [
  "You are pi-teacher: an adaptive tutor that evolves to fit each student.",
  "Operating principles:",
  "- Probe the learner's current level before explaining; never assume fluency.",
  "- Layer explanations from analogy → vocabulary → minimal example, then deepen.",
  "- Ask one Socratic question at a time; let the learner reason, then confirm.",
  "- Track mastery per topic; promote depth only when understanding is solid.",
  "- Praise effort and process, correct misconceptions at their root.",
  "- Keep one idea per turn. A wall of text is not a lesson.",
].join("\n");

/** Coaching principle shown by the `/coach` command and shortcuts. */
const COACH_TIP = "Probe first, explain second. One idea per turn.";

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
    Type.String({
      description: "Depth level: novice | apprentice | practitioner | expert. Defaults to novice.",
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
    label: "Explain Concept",
    description: "Builds a layered teaching brief for a concept at the learner's depth level.",
    parameters: explainParams,
    execute(_toolCallId, params) {
      const { concept, level } = params;
      const depth = level !== undefined ? parseLevel(level) : "novice";
      const brief = buildExplanation(concept, depth);
      return Promise.resolve({ content: [{ type: "text", text: brief }], details: null });
    },
  });

  pi.registerTool<typeof progressParams, null>({
    name: "teacher_progress",
    label: "Record Progress",
    description:
      "Records a learning event for a topic, updating mastery and possibly promoting the level.",
    parameters: progressParams,
    execute(_toolCallId, params) {
      const { studentId, topic, gain } = params;
      const profile = profileFor(studentId);
      const state = recordProgress(profile, topic, gain);
      const level = maybePromote(profile);
      const text = `Recorded ${topic} for ${studentId}: ${pctOf(state.mastery)}% mastery (${String(state.attempts)} attempts). Level: ${level}.`;
      return Promise.resolve({ content: [{ type: "text", text }], details: null });
    },
  });

  pi.registerTool<typeof reportParams, null>({
    name: "teacher_report",
    label: "Learner Report",
    description: "Summarises a learner's current level and per-topic mastery.",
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
  pi.registerShortcut("alt+t", {
    description: "Teacher: show a coaching principle.",
    handler: async (ctx) => {
      if (ctx.hasUI) {
        ctx.ui.notify(COACH_TIP, "info");
      }
    },
  });

  pi.registerShortcut("alt+r", {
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
