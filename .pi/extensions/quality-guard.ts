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
  // ESLint (all flat-config variants).
  "eslint.config.js",
  "eslint.config.mjs",
  "eslint.config.cjs",
  "eslint.config.ts",
  // Prettier (all config variants).
  ".prettierrc",
  ".prettierrc.json",
  ".prettierrc.js",
  ".prettierrc.cjs",
  "prettier.config.js",
  "prettier.config.cjs",
  ".prettierignore",
  // Vitest.
  "vitest.config.ts",
  "vitest.config.js",
  "vitest.config.mjs",
  // knip.
  "knip.json",
  "knip.jsonc",
  "knip.ts",
  // TypeScript.
  "tsconfig.json",
  "tsconfig.test.json",
  "tsconfig.build.json",
  // CRAP tooling.
  "crap-report.mjs",
  "crap-ratchet.mjs",
  "crap-baseline.json",
  // Agent contract + the guard itself (so protection cannot be disabled).
  "CLAUDE.md",
  "quality-guard.ts",
]);

/** Path substrings that lock a whole family of files regardless of location. */
const LOCKED_PATTERNS = ["scripts/crap-", "quality-guard"];

/** Reports whether a write/edit target is a locked quality-gate file. */
function isLocked(filePath: string): boolean {
  if (LOCKED_FILES.has(basename(filePath))) {
    return true;
  }
  return LOCKED_PATTERNS.some((pattern) => filePath.includes(pattern));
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
