# pi-teacher

Pi package derived from Matt Pocock's `teach` skill. The source of truth is `skills/pi-teacher/SKILL.md`; every extension, prompt, agent, theme, and helper must extend that skill, not replace or duplicate it.

## Load it

```bash
pi -e .              # local dev, from this repo
pi -e npm:pi-teacher # once published
```

## Component map

| Component     | Location                                             | Rule                                                                                                         |
| ------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Core skill    | `skills/pi-teacher/SKILL.md`                         | canonical teaching contract                                                                                  |
| Format guides | `skills/pi-teacher/*-FORMAT.md`                      | durable workspace file formats                                                                               |
| Add-on skills | `skills/adaptive-learning`, `skills/socratic-method` | narrow extensions to `pi-teacher`                                                                            |
| Extension     | `extension.ts`                                       | wiring only; adapters in `ext/`, logic in `src/`                                                             |
| Adapters      | `ext/`                                               | thin pi-SDK I/O + dialog flows (state, tools, interactions, hooks, persona, llm, widgets); no business logic |
| Engine        | `src/`                                               | pure tested logic: paths, records, scheduler, harvest, quiz, evidence, gate, governor, protege, socratic     |
| Prompts       | `prompts/*.md`                                       | begin by referencing `pi-teacher`                                                                            |
| Agents        | `agents/*.md`                                        | specialists under the same skill contract                                                                    |
| Theme         | `themes/classroom.json`                              | reading surface for lessons/references                                                                       |
| Shortcuts     | `extension.ts` (`registerShortcut`)                  | no static keybindings manifest                                                                               |

## Durable teaching workspace

The upstream skill owns the learning model. All human learning artifacts live under `learning/` in the repo where pi runs (`learning/MISSION.md`, `learning/RESOURCES.md`, `learning/lessons/`, `learning/reference/`, `learning/learning-records/`, `learning/GLOSSARY.md`, `learning/assets/`, `learning/NOTES.md`, `learning/katas/`). Machine state lives under `.pi-teacher/` (`profile.json`, `deck.json`, `evidence.json`) and is extension-owned. `src/paths.ts` is the single source of truth for these locations; never hardcode them elsewhere.

## Quality gates

```bash
npm run check
```

Runs: typecheck → prettier → eslint → vitest coverage → CRAP ≤ 5 → knip.

## Locked by quality guard

Do not casually edit: `eslint.config.js`, `.prettierrc`, `.prettierignore`, `scripts/crap-*.mjs`, `vitest.config.ts`, `knip.json`, `tsconfig.json`, `tsconfig.test.json`, `CLAUDE.md`.

## Conventions

- Public functions need JSDoc with `@param`, `@returns`, `@example`.
- Max complexity 8, max cognitive 10, max 40 lines/function, max 250 lines/file, CRAP ≤ 5.
- Max 3 params/function; interfaces ≤ 15 fields, inline object types ≤ 8 fields (`local/max-type-members`).
- Relative TS imports use `.js` specifiers.
- Use TypeBox schemas and Pi `StringEnum` for enum strings.
- Keep prose changes short; put durable pedagogy in `skills/pi-teacher/SKILL.md`.
