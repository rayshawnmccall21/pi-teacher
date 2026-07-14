/**
 * Self-contained offline HTML lesson document builder for pi-teacher.
 *
 * Extends Matt Pocock's single-HTML-lesson contract: it links the shared
 * stylesheet, opens with warm second-person copy tying the lesson to the
 * mission (Mayer personalization), segments the body into learner-paced steps
 * (segmenting principle), embeds a generate-before-reveal retrieval check
 * (testing effect) plus optional interactive widgets, cites one primary
 * source, links related lessons and references, reminds the learner to ask the
 * tutor followups, and shows a native `<progress>` bar. Widget fragments are
 * composed from the sibling widget builders. Pure functions only — no I/O.
 *
 * @packageDocumentation
 */

import { escapeHtml, escapeAttribute } from "./html-escape.js";
import { buildQuizWidget, type QuizWidgetOptions } from "./quiz-widget.js";
import { buildMatchGame, type MatchGameOptions } from "./match-game.js";
import { buildFlashcards, type FlashcardOptions } from "./flashcard-widget.js";
import { buildSim, type SimTemplateOptions } from "./sim-template.js";
import { sharedLessonCss } from "./lesson-css.js";

export { sharedLessonCss } from "./lesson-css.js";
export type { QuizWidgetOptions } from "./quiz-widget.js";
export type { MatchGameOptions } from "./match-game.js";
export type { FlashcardOptions } from "./flashcard-widget.js";
export type { SimTemplateOptions } from "./sim-template.js";

/** Zero-based index of the first (visible) step in a segmented lesson. */
const FIRST_STEP = 0;

/** Amount added to a zero-based step index to display a human step number. */
const HUMAN_OFFSET = 1;

/**
 * One authored lesson section rendered as a single learner-paced step.
 *
 * @example
 * `{ heading: "Intro", html: "<p>A closure captures variables.</p>" }` renders
 * one step whose heading is escaped and whose body markup is trusted.
 */
export interface LessonSection {
  /** The step heading, shown as an escaped focus target for the step. */
  heading: string;
  /** The trusted tutor-authored body markup, inserted without escaping. */
  html: string;
}

/**
 * A generate-before-reveal multiple-choice retrieval check for the lesson.
 *
 * @example
 * `{ question: "Q", choices: ["a", "b"], answer: 1, why: "..." }` renders as a
 * reused quiz widget with a single item.
 */
export interface RetrievalCheck {
  /** The question the learner answers from memory before revealing feedback. */
  question: string;
  /** The selectable answer options presented to the learner. */
  choices: string[];
  /** The zero-based index into `choices` of the correct option. */
  answer: number;
  /** The response-specific explanation revealed as feedback after answering. */
  why: string;
}

/**
 * A discriminated widget request dispatched to its matching builder.
 *
 * @example
 * A spec whose kind is `quiz` and whose data holds a `widgetId` and `mcq`
 * selects the quiz builder; the kind chooses which builder receives the data.
 */
export type WidgetSpec =
  | {
      /** Selects the interactive quiz builder. */
      kind: "quiz";
      /** The options forwarded to the quiz builder. */
      data: QuizWidgetOptions;
    }
  | {
      /** Selects the term/definition match-game builder. */
      kind: "match";
      /** The options forwarded to the match-game builder. */
      data: MatchGameOptions;
    }
  | {
      /** Selects the flip-card flashcard builder. */
      kind: "flashcards";
      /** The options forwarded to the flashcard builder. */
      data: FlashcardOptions;
    }
  | {
      /** Selects the slider-driven simulation builder. */
      kind: "sim";
      /** The options forwarded to the simulation builder. */
      data: SimTemplateOptions;
    };

/**
 * The single most-trusted source the learner is pointed to for the topic.
 *
 * @example
 * `{ label: "MDN Closures", url: "https://mdn.example/closures" }` renders as a
 * cited anchor described as the primary source.
 */
export interface PrimarySource {
  /** The human-readable, escaped label for the source anchor. */
  label: string;
  /** The source URL, escaped for a double-quoted `href` attribute. */
  url: string;
}

/**
 * A cross-link to a related lesson or reference document.
 *
 * @example
 * `{ label: "Scope", href: "0002-scope.html" }` renders as an escaped anchor.
 */
export interface RelatedLink {
  /** The human-readable, escaped anchor text for the link. */
  label: string;
  /** The link target, escaped for a double-quoted `href` attribute. */
  href: string;
}

/**
 * The full set of inputs describing one lesson document to build.
 *
 * @example
 * An options object carrying a `lessonId`, `title`, `missionTie`, `sections`,
 * `retrievalCheck`, `primarySource`, and `relatedLinks` builds a complete
 * lesson document via {@link buildLessonHtml}.
 */
export interface LessonOptions {
  /** The stable lesson id, escaped into the `data-lesson` attribute. */
  lessonId: string;
  /** The lesson title, escaped into the document `<title>` and heading. */
  title: string;
  /** The mission tie shown in the warm second-person banner. */
  missionTie: string;
  /** The authored sections rendered as segmented, learner-paced steps. */
  sections: LessonSection[];
  /** The generate-before-reveal retrieval check for the lesson. */
  retrievalCheck: RetrievalCheck;
  /** The single most-trusted source cited for the topic. */
  primarySource: PrimarySource;
  /** The cross-links to related lessons and reference documents. */
  relatedLinks: RelatedLink[];
  /** The optional interactive widgets embedded after the retrieval check. */
  widgets?: WidgetSpec[];
}

/** Inline script advancing segmented steps; keyboard- and a11y-friendly. */
const STEP_SCRIPT =
  "<script>(function(){" +
  "var main=document.querySelector('.pt-lesson');if(!main){return;}" +
  "var steps=Array.prototype.slice.call(main.querySelectorAll('.pt-step'));" +
  "var bar=main.querySelector('.pt-progress');var live=main.querySelector('.pt-step-live');" +
  "var i=0;function render(focus){steps.forEach(function(s,n){s.hidden=n!==i;});" +
  "if(bar){bar.value=i+1;}if(live){live.textContent='Step '+(i+1)+' of '+steps.length;}" +
  "if(focus){var h=steps[i].querySelector('.pt-step-head');if(h){h.focus();}}}" +
  "function go(d){i=Math.min(steps.length-1,Math.max(0,i+d));render(true);}" +
  "main.querySelectorAll('[data-step-prev]').forEach(function(b){" +
  "b.addEventListener('click',function(){go(-1);});});" +
  "main.querySelectorAll('[data-step-next]').forEach(function(b){" +
  "b.addEventListener('click',function(){go(1);});});" +
  "render(false);})();</script>";

/**
 * Renders the document head: charset, viewport, escaped title, and stylesheet.
 *
 * @param title - The lesson title, escaped into the `<title>` element.
 *
 * @returns The `<head>` element markup as a string.
 *
 * @example
 * `renderHead("X")` returns a `<head>` linking `../assets/lesson.css`.
 */
function renderHead(title: string): string {
  return (
    "<head>" +
    '<meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${escapeHtml(title)}</title>` +
    '<link rel="stylesheet" href="../assets/lesson.css">' +
    "</head>"
  );
}

/**
 * Renders the warm second-person mission-tie banner.
 *
 * @param missionTie - The mission phrase woven into the escaped copy.
 *
 * @returns The mission-tie banner markup as a string.
 *
 * @example
 * `renderMissionTie("ship")` returns a banner mentioning the escaped phrase.
 */
function renderMissionTie(missionTie: string): string {
  return (
    '<aside class="pt-callout pt-mission">' +
    `<p>You're learning this to help you ${escapeHtml(missionTie)}. Keep that win in view as you go.</p>` +
    "</aside>"
  );
}

/**
 * Renders one authored section as a segmented step container.
 *
 * The heading is escaped and focusable; the body markup is trusted and inserted
 * raw. All steps but the first carry `hidden` so the learner advances at their
 * own pace.
 *
 * @param section - The authored section to render.
 * @param index - The zero-based position of the step in the sequence.
 *
 * @returns The step's `<section>` markup as a string.
 *
 * @example
 * `renderStep({ heading: "H", html: "<p>b</p>" }, 0)` returns a visible step.
 */
function renderStep(section: LessonSection, index: number): string {
  const hidden = index === FIRST_STEP ? "" : " hidden";
  return (
    `<section class="pt-step"${hidden}>` +
    `<h2 class="pt-step-head" tabindex="-1">${escapeHtml(section.heading)}</h2>` +
    section.html +
    "</section>"
  );
}

/**
 * Renders every section as steps plus the nav, live region, and step script.
 *
 * @param sections - The authored sections to segment into steps.
 *
 * @returns The segmented-steps region markup as a string.
 *
 * @example
 * `renderSteps([{ heading: "H", html: "<p>b</p>" }])` returns one step and nav.
 */
function renderSteps(sections: LessonSection[]): string {
  const steps = sections.map((section, index) => renderStep(section, index)).join("");
  const nav =
    '<div class="pt-step-nav">' +
    '<button type="button" data-step-prev>Prev</button>' +
    '<button type="button" data-step-next>Next</button>' +
    "</div>";
  const label = `Step ${String(FIRST_STEP + HUMAN_OFFSET)} of ${String(sections.length)}`;
  const live = `<p class="pt-step-live" aria-live="polite" role="status">${escapeHtml(label)}</p>`;
  return `<div class="pt-steps">${steps}${nav}${live}</div>${STEP_SCRIPT}`;
}

/**
 * Renders the retrieval check by reusing the shared quiz widget builder.
 *
 * @param lessonId - The lesson id used to scope the check widget id.
 * @param check - The retrieval-check question, choices, answer, and rationale.
 *
 * @returns The quiz-widget fragment for the retrieval check.
 *
 * @example
 * `renderCheck("x", check)` returns a `pt-quiz` fragment with id `x-check`.
 */
function renderCheck(lessonId: string, check: RetrievalCheck): string {
  const widget = buildQuizWidget({
    widgetId: `${lessonId}-check`,
    mcq: [
      { question: check.question, choices: check.choices, answer: check.answer, why: check.why },
    ],
  });
  return (
    '<section class="pt-check-block">' +
    "<h2>Quick check — try it from memory first</h2>" +
    widget +
    "</section>"
  );
}

/**
 * Dispatches one widget spec to its matching builder fragment.
 *
 * @param spec - The discriminated widget spec to render.
 *
 * @returns The widget's HTML fragment as a string.
 *
 * @example
 * `renderWidget({ kind: "quiz", data })` returns a `pt-quiz` fragment.
 */
function renderWidget(spec: WidgetSpec): string {
  switch (spec.kind) {
    case "quiz": {
      return buildQuizWidget(spec.data);
    }
    case "match": {
      return buildMatchGame(spec.data);
    }
    case "flashcards": {
      return buildFlashcards(spec.data);
    }
    case "sim": {
      return buildSim(spec.data);
    }
  }
}

/**
 * Renders the optional interactive widgets block.
 *
 * @param widgets - The widget specs to render, or undefined when none exist.
 *
 * @returns The widgets block markup, or an empty string when none are given.
 *
 * @example
 * `renderWidgets([{ kind: "quiz", data }])` returns a `pt-widgets` block.
 */
function renderWidgets(widgets: WidgetSpec[] | undefined): string {
  if (widgets === undefined || widgets.length === 0) {
    return "";
  }
  const fragments = widgets.map((spec) => renderWidget(spec)).join("");
  return `<section class="pt-widgets"><h2>Practice</h2>${fragments}</section>`;
}

/**
 * Renders the primary-source citation block.
 *
 * @param source - The single most-trusted source to cite.
 *
 * @returns The primary-source block markup as a string.
 *
 * @example
 * `renderSourceBlock({ label: "MDN", url: "https://mdn.example" })` returns a
 * cited anchor described as the primary source.
 */
function renderSourceBlock(source: PrimarySource): string {
  return (
    '<section class="pt-source">' +
    "<h2>Read this next</h2>" +
    "<p>The single source I trust most on this: " +
    `<a href="${escapeAttribute(source.url)}">${escapeHtml(source.label)}</a>.</p>` +
    "</section>"
  );
}

/**
 * Renders the related-lessons and reference cross-links.
 *
 * @param links - The related links to render as escaped anchors.
 *
 * @returns The related-links block markup as a string.
 *
 * @example
 * `renderRelated([{ label: "Scope", href: "0002-scope.html" }])` returns a
 * list holding one escaped anchor.
 */
function renderRelated(links: RelatedLink[]): string {
  const items = links
    .map((link) => `<li><a href="${escapeAttribute(link.href)}">${escapeHtml(link.label)}</a></li>`)
    .join("");
  return `<nav class="pt-related"><h2>Related lessons</h2><ul>${items}</ul></nav>`;
}

/**
 * Renders the ask-your-tutor followup reminder mandated by the contract.
 *
 * @returns The followup-reminder markup as a string.
 *
 * @example
 * `renderFollowup()` returns a callout inviting a tutor followup.
 */
function renderFollowup(): string {
  return (
    '<aside class="pt-callout pt-followup">' +
    "<p>Stuck or curious? Ask your tutor a followup question — that's what I'm here for.</p>" +
    "</aside>"
  );
}

/**
 * Renders the native progress bar reflecting step advancement.
 *
 * @param stepCount - The total number of steps, used as the progress maximum.
 *
 * @returns The `<progress>` element markup as a string.
 *
 * @example
 * `renderProgress(3)` returns a `<progress class="pt-progress" max="3">`.
 */
function renderProgress(stepCount: number): string {
  const max = Math.max(HUMAN_OFFSET, stepCount);
  return `<progress class="pt-progress" value="${String(HUMAN_OFFSET)}" max="${String(max)}"></progress>`;
}

/**
 * Builds a full self-contained, offline HTML lesson document.
 *
 * Composes the head, mission-tie banner, native progress bar, segmented steps,
 * reused retrieval-check quiz, optional widgets, primary-source citation,
 * related links, and followup reminder into one `<!doctype html>` document.
 * Headings, the title, the mission tie, and labels are escaped; section bodies
 * and widget fragments are trusted. The document ends with a trailing newline.
 *
 * @param opts - The full lesson inputs to render.
 *
 * @returns The complete lesson HTML document as a string.
 *
 * @throws Error When an embedded simulation widget has an unsafe compute expression.
 *
 * @example
 * `buildLessonHtml({ lessonId: "0001-x", title: "X", ... })` returns a full
 * lesson document ending with a newline.
 */
export function buildLessonHtml(opts: LessonOptions): string {
  const body =
    `<main class="pt-lesson" data-lesson="${escapeAttribute(opts.lessonId)}">` +
    `<h1>${escapeHtml(opts.title)}</h1>` +
    renderMissionTie(opts.missionTie) +
    renderProgress(opts.sections.length) +
    renderSteps(opts.sections) +
    renderCheck(opts.lessonId, opts.retrievalCheck) +
    renderWidgets(opts.widgets) +
    renderSourceBlock(opts.primarySource) +
    renderRelated(opts.relatedLinks) +
    renderFollowup() +
    "</main>";
  return `<!doctype html>\n<html lang="en">${renderHead(opts.title)}<body>${body}</body></html>\n`;
}

/**
 * Wraps an arbitrary widget fragment in a self-contained offline page.
 *
 * Inlines {@link sharedLessonCss} in a `<style>` block so the page runs from
 * `file://` with no sibling stylesheet, escapes the title, and inserts the
 * trusted body fragment verbatim. The document ends with a trailing newline.
 *
 * @param opts - The escaped page title and the trusted body fragment to wrap.
 *
 * @returns The complete standalone HTML document as a string.
 *
 * @example
 * `wrapStandalonePage({ title: "Game", bodyHtml: fragment })` returns a full
 * page inlining the shared CSS.
 */
export function wrapStandalonePage(opts: { title: string; bodyHtml: string }): string {
  return (
    "<!doctype html>\n" +
    '<html lang="en"><head>' +
    '<meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${escapeHtml(opts.title)}</title>` +
    `<style>${sharedLessonCss()}</style>` +
    `</head><body>${opts.bodyHtml}</body></html>\n`
  );
}
