/**
 * Lifecycle event wiring for pi-teacher.
 *
 * session_start loads state from disk; before_agent_start injects the
 * persona; input applies interrogatives (?why/?how/?what-if) and the mastery
 * gate; tool_call enforces the fading gate and predict-before-run;
 * tool_result appends prediction checks; agent_end runs the Socratic
 * precheck, glossary harvest, and the end-of-turn recall offer.
 */

import { existsSync, readFileSync } from "node:fs";
import {
  isToolCallEventType,
  type AgentEndEvent,
  type ExtensionAPI,
  type ExtensionContext,
  type ToolCallEvent,
} from "@mariozechner/pi-coding-agent";

/** Transcript message list, as delivered by the agent_end event. */
type AgentMessages = AgentEndEvent["messages"];
import {
  addCard,
  blockReason,
  deriveGatePolicy,
  dueQuizTopics,
  elaborationPrompt,
  gateAnnotation,
  gateStatus,
  missingGlossaryCards,
  parseGlossary,
  parseInterrogative,
  precheckTurn,
  predictionText,
  shouldBlockEdit,
  wantsAdvance,
  workspacePaths,
} from "../src/index.js";
import { inputGuarded } from "./dialog.js";
import { buildPersona } from "./persona.js";
import { ensureLoaded, loadState, saveDeck, saveProfile, type TeacherState } from "./state.js";
import { refreshWidgets } from "./widgets.js";

/** Minimum gap between predict-before-run prompts. */
const PREDICTION_INTERVAL_MS = 10 * 60 * 1000;

/** Minimum gap between end-of-turn recall offers. */
const RECALL_INTERVAL_MS = 30 * 60 * 1000;

/** Auto-dismiss timeout for the recall-offer dialog. */
const RECALL_CONFIRM_TIMEOUT_MS = 30_000;

/** Tool calls in a turn before the recall gate considers the turn substantial. */
const MIN_TOOL_CALLS_FOR_RECALL = 2;

/** Command prefixes considered too trivial for a prediction prompt. */
const TRIVIAL_PREFIXES = ["ls", "cat", "pwd", "cd", "echo", "git status"];

function isTrivialCommand(command: string): boolean {
  const trimmed = command.trim();
  return TRIVIAL_PREFIXES.some((prefix) => trimmed === prefix || trimmed.startsWith(`${prefix} `));
}

/** Extracts the target path from an edit/write tool call, or null. */
function editPathOf(event: ToolCallEvent): string | null {
  if (isToolCallEventType("edit", event) || isToolCallEventType("write", event)) {
    return event.input.path;
  }
  return null;
}

/** Text of the last assistant message in the transcript. */
function lastAssistantText(messages: AgentMessages): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message !== undefined && message.role === "assistant") {
      return message.content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n");
    }
  }
  return "";
}

/** Counts tool calls made since the last user message. */
function toolCallsThisTurn(messages: AgentMessages): number {
  let count = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message === undefined) {
      continue;
    }
    if (message.role === "user") {
      break;
    }
    if (message.role === "assistant") {
      count += message.content.filter((part) => part.type === "toolCall").length;
    }
  }
  return count;
}

/** Handles ?why/?how/?what-if: capture the learner's attempt, then transform. */
async function handleInterrogative(
  ctx: ExtensionContext,
  text: string,
): Promise<{ action: "transform"; text: string } | undefined> {
  const interrogative = parseInterrogative(text);
  if (interrogative === null || !ctx.hasUI) {
    return undefined;
  }
  const topicLabel = interrogative.topic !== "" ? interrogative.topic : "what just happened";
  const attempt =
    (await ctx.ui.editor(`Before I answer — your best explanation of ${topicLabel}:`, "")) ?? "";
  return { action: "transform", text: elaborationPrompt({ interrogative, attempt }) };
}

/** Appends the mastery-gate annotation when advancing past a weak topic. */
function handleAdvanceGate(
  state: TeacherState,
  text: string,
): { action: "transform"; text: string } | undefined {
  const weakest = dueQuizTopics({ profile: state.profile })[0];
  if (weakest === undefined) {
    return undefined;
  }
  const attempts = state.profile.topics[weakest]?.attempts ?? 0;
  const status = gateStatus(state.profile, weakest);
  if (attempts >= 1 && !status.mastered) {
    return { action: "transform", text: `${text}\n\n${gateAnnotation(status)}` };
  }
  return undefined;
}

/** Asks for a prediction before a substantial bash command (throttled). */
async function maybeAskPrediction(
  ctx: ExtensionContext,
  state: TeacherState,
  toolCallId: string,
  command: string,
): Promise<void> {
  if (isTrivialCommand(command)) {
    return;
  }
  const now = Date.now();
  if (
    state.lastPredictionAskAt !== null &&
    now - state.lastPredictionAskAt < PREDICTION_INTERVAL_MS
  ) {
    return;
  }
  state.lastPredictionAskAt = now;
  const prediction = await inputGuarded({
    state,
    ctx,
    title: `Predict: what happens when this runs?\n  ${command}\n(Esc to skip)`,
  });
  if (prediction !== undefined && prediction.trim() !== "") {
    state.pendingPredictions.set(toolCallId, prediction);
  }
}

/** Harvests new glossary terms into the review deck. */
function harvestGlossary(ctx: ExtensionContext, state: TeacherState): void {
  const glossaryPath = workspacePaths(ctx.cwd).glossary;
  if (!existsSync(glossaryPath)) {
    return;
  }
  let markdown: string;
  try {
    markdown = readFileSync(glossaryPath, "utf8");
  } catch {
    return;
  }
  const cards = missingGlossaryCards({
    deck: state.deck,
    entries: parseGlossary(markdown),
    now: new Date(),
  });
  if (cards.length === 0) {
    return;
  }
  for (const card of cards) {
    state.deck = addCard({ deck: state.deck, card });
  }
  saveDeck(state);
  if (ctx.hasUI) {
    ctx.ui.notify(`Harvested ${String(cards.length)} glossary cards into the review deck`, "info");
  }
}

/** Offers an end-of-turn recall quiz after substantial tool-using turns. */
async function maybeOfferRecall(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  state: TeacherState,
  messages: AgentMessages,
): Promise<void> {
  if (!state.teachingMode || !ctx.hasUI) {
    return;
  }
  if (toolCallsThisTurn(messages) < MIN_TOOL_CALLS_FOR_RECALL) {
    return;
  }
  if (
    state.lastRecallOfferAt !== null &&
    Date.now() - new Date(state.lastRecallOfferAt).getTime() < RECALL_INTERVAL_MS
  ) {
    return;
  }
  const ok = await ctx.ui.confirm(
    "Recall check",
    "Quiz you briefly on what we just did? (builds storage strength)",
    { timeout: RECALL_CONFIRM_TIMEOUT_MS },
  );
  state.lastRecallOfferAt = new Date().toISOString();
  saveProfile(state);
  if (ok) {
    pi.sendUserMessage(
      "Quiz me on what we just did this session: pick the 2–3 most load-bearing ideas from the work above and run them through teacher_quiz (mix mcq + recall).",
    );
  }
}

/** Registers every pi-teacher lifecycle hook. */
export function registerHooks(pi: ExtensionAPI, state: TeacherState): void {
  pi.on("session_start", (_event, ctx) => {
    loadState(state, ctx.cwd);
    refreshWidgets(ctx, state);
  });

  pi.on("before_agent_start", (event, ctx) => {
    ensureLoaded(state, ctx.cwd);
    const persona = buildPersona(state);
    const merged = event.systemPrompt.length > 0 ? `${event.systemPrompt}\n\n${persona}` : persona;
    return { systemPrompt: merged };
  });

  pi.on("input", async (event, ctx) => {
    ensureLoaded(state, ctx.cwd);
    if (event.source !== "interactive") {
      return undefined;
    }
    if (state.socratic) {
      state.lastLearnerAnswer = event.text;
    }
    if (event.text.trimStart().startsWith("?")) {
      return handleInterrogative(ctx, event.text);
    }
    if (state.teachingMode && wantsAdvance(event.text)) {
      return handleAdvanceGate(state, event.text);
    }
    return undefined;
  });

  pi.on("tool_call", async (event, ctx) => {
    ensureLoaded(state, ctx.cwd);
    if (!state.teachingMode) {
      return undefined;
    }
    const path = editPathOf(event);
    if (path !== null) {
      const policy = deriveGatePolicy(state.profile.level);
      if (shouldBlockEdit({ policy, path, learnerFiles: state.learnerFiles, root: ctx.cwd })) {
        return { block: true, reason: blockReason({ policy, path }) };
      }
      return undefined;
    }
    if (ctx.hasUI && isToolCallEventType("bash", event)) {
      await maybeAskPrediction(ctx, state, event.toolCallId, event.input.command);
    }
    return undefined;
  });

  pi.on("tool_result", (event) => {
    const prediction = state.pendingPredictions.get(event.toolCallId);
    if (prediction === undefined) {
      return undefined;
    }
    state.pendingPredictions.delete(event.toolCallId);
    const commandRaw = event.input["command"];
    const command = typeof commandRaw === "string" ? commandRaw : "";
    return {
      content: [...event.content, { type: "text", text: predictionText({ command, prediction }) }],
    };
  });

  pi.on("agent_end", async (event, ctx) => {
    ensureLoaded(state, ctx.cwd);
    if (state.socratic) {
      const check = precheckTurn(lastAssistantText(event.messages));
      state.violationNote = check.ok ? null : (check.note ?? null);
    }
    harvestGlossary(ctx, state);
    await maybeOfferRecall(pi, ctx, state, event.messages);
    refreshWidgets(ctx, state);
  });
}
