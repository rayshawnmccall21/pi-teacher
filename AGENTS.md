# pi-teacher

Adaptive teaching package for [Pi](https://github.com/badlogic/pi-mono). Turns the agent into a tutor that **evolves to fit each student**: probes level, layers explanation, tracks per-topic mastery, promotes depth as understanding solidifies.

## Load it

```bash
# local dev (run from inside this repo):
pi -e .
# or just `pi` — .pi/extensions/template.ts auto-loads it
# once published to npm:
pi -e npm:pi-teacher
```

## Component map — what lives where

| Component                                         | Location                            | Loads as                                                                  |
| ------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| Extension (tools, commands, shortcuts, persona)   | `extension.ts`                      | `pi.extensions`                                                           |
| Pure teaching engine (mastery, levels, scaffolds) | `src/`                              | tested business logic                                                     |
| Skills                                            | `skills/*/SKILL.md`                 | auto-teaching + `/skill:name`                                             |
| Prompt templates                                  | `prompts/*.md`                      | `/explain`, `/quiz`, `/assess`                                            |
| Themes                                            | `themes/*.json`                     | selectable via `/settings`                                                |
| Subagents                                         | `agents/*.md`                       | `/run tutor`, `/run curriculum-designer`                                  |
| **Keybindings**                                   | `extension.ts` (`registerShortcut`) | Pi packages ship shortcuts via extension — no static keybindings manifest |

`package.json#pi` declares every resource type. Adding a component = drop it in the conventional dir; it auto-loads.

## How the engine works

Learner profile carries a `level` (novice → apprentice → practitioner → expert) and per-topic `mastery` in [0,1]. Teaching adds mastery; average mastery ≥ 0.8 promotes the level. All logic is pure and in `src/` — keep the extension a thin adapter.

## Quality gates (non-negotiable)

```
npm run check
```

Runs: typecheck → prettier → eslint → vitest coverage → CRAP ≤ 5 → knip.

## Red/Green TDD

Write a failing test first, then minimum code to pass, then refactor. Tests live next to source: `src/foo.ts` → `src/foo.test.ts`. Never ship implementation without a test.

## Do not modify (locked by quality-guard)

`eslint.config.js` · `.prettierrc`/`.prettierignore` · `scripts/crap-*.mjs` · `vitest.config.ts` · `knip.json` · `tsconfig.json`/`tsconfig.test.json` · `CLAUDE.md`

## Conventions

- `extension.ts` — thin Pi adapter. All logic in `src/`.
- Public functions need JSDoc (`@param`, `@returns`, `@example`).
- Max complexity 8, max cognitive 10, max 50 lines/function, CRAP ≤ 5.
- Relative imports use `.js` specifiers (ESM), even though source is `.ts`.
- Markdown frontmatter is load-bearing — `name`/`description` drive skill + agent discovery.
