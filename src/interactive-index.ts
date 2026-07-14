/**
 * Public re-export surface for the interactive-lesson layer of pi-teacher.
 *
 * Groups the pure lesson/widget builders and their option types behind a single
 * import specifier so the Pi-facing adapters in `ext/` (and knip's dependency
 * graph) see every interactive builder as consumed public API. Pure re-exports
 * only — no logic and no I/O.
 *
 * @packageDocumentation
 */

export { sharedLessonCss } from "./lesson-css.js";

export { buildQuizWidget, type QuizWidgetOptions } from "./quiz-widget.js";

export { buildMatchGame, type MatchGameOptions } from "./match-game.js";

export { buildFlashcards, type FlashcardOptions } from "./flashcard-widget.js";

export { buildSim, type SimTemplateOptions } from "./sim-template.js";

export {
  buildLessonHtml,
  wrapStandalonePage,
  type LessonOptions,
  type WidgetSpec,
} from "./lesson-template.js";
