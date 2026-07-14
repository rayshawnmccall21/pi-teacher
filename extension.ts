/**
 * Pi extension entry point for pi-teacher.
 *
 * Thin wiring only: creates the shared teacher state and hands it to the
 * runtime adapters in `ext/` — tools (`ext/tools.ts`), commands and
 * shortcuts (`ext/interactions.ts`), and lifecycle hooks (`ext/hooks.ts`).
 * All pure logic lives in `src/`; all filesystem locations come from
 * `src/paths.ts` (human artifacts under `learning/`, machine state under
 * `.pi-teacher/`).
 *
 * @packageDocumentation
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { registerHooks } from "./ext/hooks.js";
import { registerInteractions } from "./ext/interactions.js";
import { createTeacherState } from "./ext/state.js";
import { registerTools } from "./ext/tools.js";

/** Shared single-learner state, persisted under `.pi-teacher/`. */
const state = createTeacherState();

export default function piTeacher(pi: ExtensionAPI): void {
  registerTools(pi, state);
  registerInteractions(pi, state);
  registerHooks(pi, state);
}
