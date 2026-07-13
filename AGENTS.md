# pi-teacher

Pi package derived from Matt Pocock's `teach` skill. The source of truth is `skills/pi-teacher/SKILL.md`; every extension, prompt, agent, theme, and helper must extend that skill, not replace or duplicate it.

## Load it

```bash
pi -e .              # local dev, from this repo
pi -e npm:pi-teacher # once published
```

## Component map

| Component     | Location                                             | Rule                                      |
| ------------- | ---------------------------------------------------- | ----------------------------------------- |
| Core skill    | `skills/pi-teacher/SKILL.md`                         | canonical teaching contract               |
| Format guides | `skills/pi-teacher/*-FORMAT.md`                      | durable workspace file formats            |
| Add-on skills | `skills/adaptive-learning`, `skills/socratic-method` | narrow extensions to `pi-teacher`         |
| Extension     | `extension.ts`                                       | runtime helpers only; all logic in `src/` |
| Engine        | `src/`                                               | ephemeral session overlay, fully tested   |
| Prompts       | `prompts/*.md`                                       | begin by referencing `pi-teacher`         |
| Agents        | `agents/*.md`                                        | specialists under the same skill contract |
| Theme         | `themes/classroom.json`                              | reading surface for lessons/references    |
| Shortcuts     | `extension.ts` (`registerShortcut`)                  | no static keybindings manifest            |

## Durable teaching workspace

The upstream skill owns the learning model: `MISSION.md`, `RESOURCES.md`, `lessons/`, `reference/`, `learning-records/`, `GLOSSARY.md`, `assets/`, and `NOTES.md`. `teacher_progress` and `teacher_report` are convenience overlays, not durable truth.

## Quality gates

```bash
npm run check
```

Runs: typecheck → prettier → eslint → vitest coverage → CRAP ≤ 5 → knip.

## Locked by quality guard

Do not casually edit: `eslint.config.js`, `.prettierrc`, `.prettierignore`, `scripts/crap-*.mjs`, `vitest.config.ts`, `knip.json`, `tsconfig.json`, `tsconfig.test.json`, `CLAUDE.md`.

## Conventions

- Public functions need JSDoc with `@param`, `@returns`, `@example`.
- Max complexity 8, max cognitive 10, max 50 lines/function, CRAP ≤ 5.
- Relative TS imports use `.js` specifiers.
- Use TypeBox schemas and Pi `StringEnum` for enum strings.
- Keep prose changes short; put durable pedagogy in `skills/pi-teacher/SKILL.md`.
