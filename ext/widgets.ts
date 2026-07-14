/**
 * Widget/status rendering plus the shared learner report for pi-teacher.
 *
 * `refreshWidgets` keeps the "pi-teacher" widget (ladder + review debt) and
 * the footer status line in sync with the in-memory state; `buildReport`
 * renders the full learner report used by `teacher_report`, the f7 shortcut,
 * and `/teacher stats`.
 */

import type { ExtensionContext } from "@mariozechner/pi-coding-agent";
import {
  brierScore,
  calibrationBins,
  calibrationLines,
  dueSummary,
  governorLine,
  nextDial,
  renderLadder,
  rollingSuccess,
  summarise,
} from "../src/index.js";
import type { TeacherState } from "./state.js";

/** Refreshes the pi-teacher widget and footer status line (UI mode only). */
export function refreshWidgets(ctx: ExtensionContext, state: TeacherState): void {
  if (!ctx.hasUI) {
    return;
  }
  const due = dueSummary(state.deck, new Date());
  const dial = nextDial({ rolling: rollingSuccess({ outcomes: state.outcomes }) });
  if (state.teachingMode) {
    const lines = [
      ...renderLadder(state.profile),
      `due cards: ${String(due.due)} (overdue ${String(due.overdue)})`,
    ];
    ctx.ui.setWidget("pi-teacher", lines);
  } else {
    ctx.ui.setWidget("pi-teacher", undefined);
  }
  ctx.ui.setStatus(
    "pi-teacher",
    `pi-teacher: level ${state.profile.level} · due ${String(due.due)} · ${dial}`,
  );
}

/** Renders the Brier-score line for the report, or a placeholder when unmeasured. */
function brierLine(state: TeacherState): string {
  const score = brierScore(state.evidence.entries);
  return score === null
    ? "brier score: n/a (no confidence-tagged evidence yet)"
    : `brier score: ${score.toFixed(3)} (0 = perfectly calibrated)`;
}

/** Builds the full learner report text (profile, ladder, governor, calibration, review debt). */
export function buildReport(state: TeacherState): string {
  const rolling = rollingSuccess({ outcomes: state.outcomes });
  const due = dueSummary(state.deck, new Date());
  const lines = [
    summarise(state.profile),
    ...renderLadder(state.profile),
    governorLine({ dial: nextDial({ rolling }), rolling }),
    ...calibrationLines(calibrationBins(state.evidence.entries)),
    `review queue: ${String(due.due)} due (${String(due.overdue)} overdue), next: ${due.next ?? "nothing scheduled"}`,
    brierLine(state),
  ];
  return lines.join("\n");
}
