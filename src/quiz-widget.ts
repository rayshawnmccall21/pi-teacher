/**
 * Self-contained interactive retrieval-quiz HTML fragment builder.
 *
 * Emits a `<section class="pt-quiz">` with its own inline `<style>` and
 * `<script>` so it works offline from `file://` with no shared runtime. All
 * dynamic values are escaped ({@link escapeHtml}/{@link escapeAttribute}) and
 * all quiz data ships via {@link embedJson} in a `<script type="application/json">`
 * block that the inline script parses — data is never concatenated into JS.
 * The design embodies retrieval practice: pre-answer confidence ratings,
 * response-specific feedback with glyph-and-text (never colour alone), free
 * recall before reveal, unlimited low-stakes retries, and reduced-motion care.
 *
 * @packageDocumentation
 */

import { escapeHtml, escapeAttribute, embedJson } from "./html-escape.js";

/** Number of confidence levels offered before answering (Low/Med/High). */
const CONFIDENCE_LEVELS = 3;

/**
 * A multiple-choice quiz item with a single correct choice.
 *
 * @example
 * A closures MCQ: `{ question: "Q", choices: ["a", "b"], answer: 1, why: "..." }`.
 */
export interface QuizChoiceItem {
  /** The question prompt shown to the learner. */
  question: string;
  /** The selectable answer options, rendered as native buttons. */
  choices: string[];
  /** Zero-based index into `choices` of the correct option. */
  answer: number;
  /** The response-specific explanation revealed as feedback. */
  why: string;
}

/**
 * A free-recall item answered before its model answer is revealed.
 *
 * @example
 * `{ question: "Explain closures", acceptable: ["capture"], modelAnswer: "...", why: "..." }`.
 */
export interface RecallItem {
  /** The recall prompt the learner answers from memory. */
  question: string;
  /** Accepted key phrases used for optional self-scoring hints. */
  acceptable: string[];
  /** The exemplar answer revealed after the learner submits. */
  modelAnswer: string;
  /** The explanation shown alongside the model answer. */
  why: string;
}

/**
 * Options describing one quiz widget to build.
 *
 * @example
 * `{ widgetId: "q1", mcq: [...], mode: "immediate" }`.
 */
export interface QuizWidgetOptions {
  /** Stable id used to scope the fragment's ids, styles, and data block. */
  widgetId: string;
  /** The multiple-choice items to render. */
  mcq: QuizChoiceItem[];
  /** Optional free-recall items rendered after the MCQs. */
  recall?: RecallItem[];
  /** When feedback appears: `"immediate"` per answer, or `"end"` after a check. */
  mode?: "immediate" | "end";
}

/**
 * Renders the pre-answer confidence radio group for one item.
 *
 * The control precedes any feedback so the learner commits a confidence
 * rating before seeing whether they were right (calibration practice).
 *
 * @param name - The unique radio-group name for this item.
 *
 * @returns The confidence fieldset HTML.
 *
 * @example
 * `renderConfidence("q1-conf-0")` returns a fieldset with three radios.
 */
function renderConfidence(name: string): string {
  const attr = escapeAttribute(name);
  const labels = ["Low", "Med", "High"];
  const radios = labels
    .slice(0, CONFIDENCE_LEVELS)
    .map(
      (label) =>
        `<label><input type="radio" name="${attr}" value="${escapeAttribute(label)}" /> ${escapeHtml(label)}</label>`,
    )
    .join("");
  return `<fieldset class="pt-confidence"><legend>Confidence before answering</legend>${radios}</fieldset>`;
}

/**
 * Renders a hidden reveal block holding pre-escaped feedback content.
 *
 * The `why`/model-answer text is escaped into the DOM up front (never shipped
 * as a string for JS to inject), and the inline script only toggles the
 * `hidden` attribute so no essential content depends on script execution.
 *
 * @param glyph - The status glyph markup, or an empty string for recall.
 * @param why - The already-escaped explanatory HTML to reveal.
 *
 * @returns The hidden reveal block HTML.
 *
 * @example
 * `renderReveal("", "Escaped.")` returns a hidden `div.pt-reveal-body`.
 */
function renderReveal(glyph: string, why: string): string {
  return `<div class="pt-reveal-body" hidden>${glyph}${why}</div>`;
}

/**
 * Renders one multiple-choice item's static markup.
 *
 * Emits the prompt, confidence control, choice buttons (correct index absent
 * from the DOM — it rides in the JSON data), and an empty polite live region.
 *
 * @param item - The MCQ item to render.
 * @param index - The item's position, used to scope ids.
 * @param widgetId - The owning widget id for id scoping.
 *
 * @returns The MCQ item HTML.
 *
 * @example
 * `renderMcqItem(item, 0, "q1")` returns a `div.pt-mcq` block.
 */
function renderMcqItem(item: QuizChoiceItem, index: number, widgetId: string): string {
  const id = `${widgetId}-mcq-${String(index)}`;
  const idAttr = escapeAttribute(id);
  const buttons = item.choices
    .map(
      (choice, choiceIndex) =>
        `<button type="button" class="pt-choice" data-choice="${String(choiceIndex)}">${escapeHtml(choice)}</button>`,
    )
    .join("");
  const why = renderReveal(
    '<span class="pt-glyph pt-glyph-ok">✓</span><span class="pt-glyph pt-glyph-no">✗</span> ',
    escapeHtml(item.why),
  );
  return (
    `<div class="pt-mcq" data-mcq="${String(index)}" id="${idAttr}">` +
    `<p class="pt-q">${escapeHtml(item.question)}</p>` +
    renderConfidence(`${widgetId}-conf-${String(index)}`) +
    `<div class="pt-choices" role="group">${buttons}</div>` +
    `<p class="pt-hint">Guess — mistakes help you learn.</p>` +
    `<div class="pt-feedback" aria-live="polite">${why}</div>` +
    `</div>`
  );
}

/**
 * Renders one free-recall item's static markup.
 *
 * The learner types into the textarea and submits before the model answer's
 * reveal region is populated — free recall strengthens retrieval more than
 * recognition.
 *
 * @param item - The recall item to render.
 * @param index - The item's position, used to scope ids.
 * @param widgetId - The owning widget id for id scoping.
 *
 * @returns The recall item HTML.
 *
 * @example
 * `renderRecallItem(recall, 0, "q1")` returns a `div.pt-recall` block.
 */
function renderRecallItem(item: RecallItem, index: number, widgetId: string): string {
  const id = escapeAttribute(`${widgetId}-recall-${String(index)}`);
  const body = `${escapeHtml(item.modelAnswer)} ${escapeHtml(item.why)}`;
  return (
    `<div class="pt-recall" data-recall="${String(index)}" id="${id}">` +
    `<p class="pt-q">${escapeHtml(item.question)}</p>` +
    `<textarea class="pt-recall-input" rows="3" aria-label="Your answer from memory"></textarea>` +
    `<button type="button" class="pt-reveal" data-recall-reveal="${String(index)}">Reveal model answer</button>` +
    `<p class="pt-hint">Write from memory first — mistakes help you learn.</p>` +
    `<div class="pt-feedback" aria-live="polite">${renderReveal("", body)}</div>` +
    `</div>`
  );
}

/**
 * Builds the scoped inline stylesheet for one widget.
 *
 * Styling is class-based and honours `prefers-reduced-motion` so no essential
 * information is conveyed by motion alone.
 *
 * @returns The `<style>` element as a string.
 *
 * @example
 * `buildStyle()` returns a `<style>...</style>` string.
 */
function buildStyle(): string {
  return (
    "<style>" +
    ".pt-quiz{font-family:system-ui,sans-serif;line-height:1.5}" +
    ".pt-choice{display:block;margin:.25rem 0;transition:background .2s}" +
    ".pt-choice[aria-pressed=true]{outline:2px solid currentColor}" +
    ".pt-feedback{margin:.5rem 0}" +
    ".pt-glyph{font-weight:700;margin-right:.25rem}" +
    ".pt-glyph-ok,.pt-glyph-no{display:none}" +
    ".pt-mcq[data-result=ok] .pt-glyph-ok{display:inline}" +
    ".pt-mcq[data-result=no] .pt-glyph-no{display:inline}" +
    ".pt-confidence label{margin-right:.75rem}" +
    "@media(prefers-reduced-motion:reduce){.pt-choice{transition:none}}" +
    "</style>"
  );
}

/**
 * Builds the inline behaviour script for one widget.
 *
 * The script parses the JSON data block, wires choice buttons to
 * response-specific feedback (glyph plus text, never colour alone), gates
 * recall reveals behind submission, and defers feedback until a check in
 * `"end"` mode. Data is read from JSON, never concatenated.
 *
 * @param widgetId - The widget id, embedded as an escaped JSON string literal.
 *
 * @returns The `<script>` element as a string.
 *
 * @example
 * `buildScript("q1")` returns a `<script>...</script>` string.
 */
function buildScript(widgetId: string): string {
  const idLiteral = embedJson(widgetId);
  return (
    "<script>(function(){" +
    `var root=document.querySelector('.pt-quiz[data-widget-id]');var id=${idLiteral};` +
    "var node=document.getElementById(id+'-data');if(!node||!root){return;}" +
    "var cfg=JSON.parse(node.textContent||'{}');var end=cfg.mode==='end';" +
    // Reveal an item's pre-escaped feedback body and mark correctness.
    "function show(m,ok){m.setAttribute('data-result',ok?'ok':'no');" +
    "var b=m.querySelector('.pt-reveal-body');if(b){b.hidden=false;}}" +
    "root.querySelectorAll('.pt-mcq').forEach(function(m,i){var it=cfg.mcq[i];" +
    "m.querySelectorAll('.pt-choice').forEach(function(b){b.addEventListener('click',function(){" +
    "m.querySelectorAll('.pt-choice').forEach(function(o){o.setAttribute('aria-pressed','false');});" +
    "b.setAttribute('aria-pressed','true');var pick=Number(b.getAttribute('data-choice'));" +
    "m.dataset.picked=String(pick);if(!end){show(m,pick===it.answer);}});});});" +
    // Free recall: reveal the model answer only after the learner submits.
    "root.querySelectorAll('.pt-recall').forEach(function(r){" +
    "r.querySelector('.pt-reveal').addEventListener('click',function(){" +
    "var b=r.querySelector('.pt-reveal-body');if(b){b.hidden=false;}});});" +
    // End mode: defer every MCQ reveal until the learner checks answers.
    "var chk=root.querySelector('.pt-check');if(end&&chk){chk.addEventListener('click',function(){" +
    "root.querySelectorAll('.pt-mcq').forEach(function(m,i){var it=cfg.mcq[i];" +
    "var pick=Number(m.dataset.picked);if(!isNaN(pick)){show(m,pick===it.answer);}});});}" +
    "})();</script>"
  );
}

/**
 * Assembles the inner content (items, data block, style, and script).
 *
 * @param opts - The resolved widget options.
 * @param mode - The already-defaulted feedback mode.
 *
 * @returns The concatenated inner HTML for the section.
 *
 * @example
 * `buildInner(opts, "immediate")` returns the section's inner markup.
 */
function buildInner(opts: QuizWidgetOptions, mode: "immediate" | "end"): string {
  const hasRecall = opts.recall !== undefined && opts.recall.length > 0;
  const recallItems = opts.recall ?? [];
  const mcqHtml = opts.mcq.map((item, i) => renderMcqItem(item, i, opts.widgetId)).join("");
  const recallHtml = hasRecall
    ? recallItems.map((item, i) => renderRecallItem(item, i, opts.widgetId)).join("")
    : "";
  const check =
    mode === "end" ? `<button type="button" class="pt-check">Check answers</button>` : "";
  const dataId = escapeAttribute(`${opts.widgetId}-data`);
  const payload = embedJson({ mcq: opts.mcq, recall: recallItems, mode });
  const data = `<script type="application/json" id="${dataId}">${payload}</script>`;
  return mcqHtml + recallHtml + check + data + buildStyle() + buildScript(opts.widgetId);
}

/**
 * Builds a self-contained, accessible retrieval-quiz HTML fragment.
 *
 * Returns a `<section class="pt-quiz">` carrying an inline style, a JSON data
 * block, and an inline script — offline-ready with no external dependencies.
 * Confidence is captured before any reveal; feedback uses a glyph and text;
 * MCQ retries are unlimited and low-stakes; recall requires submission before
 * reveal; `"end"` mode defers feedback behind a Check answers button.
 *
 * @param opts - The widget id, MCQ items, optional recall items, and mode.
 *
 * @returns The complete HTML fragment as a string.
 *
 * @example
 * `buildQuizWidget({ widgetId: "q1", mcq: [...] })` returns a `<section>` fragment.
 */
export function buildQuizWidget(opts: QuizWidgetOptions): string {
  const mode: "immediate" | "end" = opts.mode ?? "immediate";
  const widgetAttr = escapeAttribute(opts.widgetId);
  return (
    `<section class="pt-quiz" data-widget-id="${widgetAttr}" data-mode="${mode}">` +
    buildInner(opts, mode) +
    `</section>`
  );
}
