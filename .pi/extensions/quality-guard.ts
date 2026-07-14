/**
 * Quality guard — blocks edits to locked quality gate files.
 *
 * Prevents agents from modifying linter, prettier, CRAP, coverage,
 * compiler, and knip configs, plus CLAUDE.md. AGENTS.md is allowed since
 * it's project-specific.
 *
 * Locked files are matched by BASENAME, not by full path, so a config file
 * stays protected even if it is moved to a new directory (e.g. `eslint.config.js`
 * or `crap-report.mjs` relocated under `config/` or `tooling/`). This keeps the
 * write/edit hook pointing at the right files regardless of where they live.
 *
 * @packageDocumentation
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { isToolCallEventType } from "@mariozechner/pi-coding-agent";
import { basename } from "node:path";

/** File basenames that must not be modified by agents (location-independent). */
const LOCKED_FILES = new Set([
  "eslint.config.js",
  "eslint.config.mjs",
  ".prettierrc",
  ".prettierignore",
  "vitest.config.ts",
  "knip.json",
  "tsconfig.json",
  "tsconfig.test.json",
  "crap-report.mjs",
  "crap-ratchet.mjs",
  "crap-baseline.json",
  "CLAUDE.md",
]);

/** Reports whether a write/edit target is a locked quality-gate file. */
function isLocked(filePath: string): boolean {
  return LOCKED_FILES.has(basename(filePath));
}

/** Message returned to the agent when it tries to touch a locked file. */
const BLOCK_REASON =
  "Quality gate file is locked. Do not modify linter, prettier, CRAP, coverage, knip, or tsconfig settings.";

export default function qualityGuard(pi: ExtensionAPI): void {
  pi.on("tool_call", (event) => {
    if (isToolCallEventType("edit", event) || isToolCallEventType("write", event)) {
      if (isLocked(event.input.path)) {
        return { block: true, reason: BLOCK_REASON };
      }
    }
    return undefined;
  });
}
