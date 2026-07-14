/**
 * Dialog-concurrency guard for pi-teacher.
 *
 * pi shows one modal dialog at a time. When the model issues several
 * dialog-opening tool calls in a single turn (e.g. two `teacher_card_add`
 * calls), a second `ctx.ui.*` await can leave the first unresolved and wedge
 * the session. These helpers serialise dialogs through a single busy flag on
 * `TeacherState`: if a dialog is already open, the guarded call skips the modal
 * and returns a caller-supplied fallback instead of competing for the UI.
 */

import type { ExtensionContext } from "@mariozechner/pi-coding-agent";
import type { TeacherState } from "./state.js";

/** Marks a dialog sequence as open; returns false when one is already active. */
export function acquireDialog(state: TeacherState): boolean {
  if (state.dialogBusy) {
    return false;
  }
  state.dialogBusy = true;
  return true;
}

/** Releases the dialog lock after a sequence of dialogs completes. */
export function releaseDialog(state: TeacherState): void {
  state.dialogBusy = false;
}

/** Runs an async dialog exclusively; returns `fallback` when one is already open. */
async function guarded<T>(state: TeacherState, fallback: T, run: () => Promise<T>): Promise<T> {
  if (state.dialogBusy) {
    return fallback;
  }
  state.dialogBusy = true;
  try {
    return await run();
  } finally {
    state.dialogBusy = false;
  }
}

/** Confirms via a guarded modal; returns `fallback` if a dialog is already open. */
export async function confirmGuarded(opts: {
  state: TeacherState;
  ctx: ExtensionContext;
  title: string;
  message: string;
  fallback: boolean;
}): Promise<boolean> {
  const { state, ctx, title, message, fallback } = opts;
  return guarded(state, fallback, () => ctx.ui.confirm(title, message));
}

/** Prompts for input via a guarded modal; returns `undefined` if one is already open. */
export async function inputGuarded(opts: {
  state: TeacherState;
  ctx: ExtensionContext;
  title: string;
  placeholder?: string;
}): Promise<string | undefined> {
  const { state, ctx, title, placeholder } = opts;
  return guarded<string | undefined>(state, undefined, () => ctx.ui.input(title, placeholder));
}
