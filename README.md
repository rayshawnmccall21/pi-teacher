# pi-teacher

Pi package built around Matt Pocock's [`teach`](https://github.com/mattpocock/skills/tree/main/skills/productivity/teach) skill.

The core is `skills/pi-teacher/SKILL.md`: a mission-first teaching workspace where learning lives in durable files (`MISSION.md`, `RESOURCES.md`, `lessons/`, `reference/`, `learning-records/`, `GLOSSARY.md`, `assets/`, `NOTES.md`). Pi components in this repo are only enhancements to that skill.

## Load it

```bash
# local development, from this repo
pi -e .

# once published to npm
pi -e npm:pi-teacher
```

Select the theme with `/settings` → `classroom`.

## What's inside

| Component                   | Role                                                                                           |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| `skills/pi-teacher/`        | Canonical upstream-derived teaching contract + format guides                                   |
| `skills/adaptive-learning/` | Small depth/mastery add-on to `pi-teacher`                                                     |
| `skills/socratic-method/`   | Narrow questioning add-on to `pi-teacher`                                                      |
| `extension.ts`              | Runtime helpers: `teacher_explain`, `teacher_progress`, `teacher_report`, `/coach`, `f6`, `f7` |
| `prompts/`                  | Thin commands: `/teach`, `/explain`, `/quiz`, `/assess`, `/lesson-plan`                        |
| `agents/`                   | Specialists that operate under `pi-teacher` (`tutor`, `curriculum-designer`)                   |
| `themes/classroom.json`     | Calm reading surface for lessons and references                                                |
| `src/`                      | Tested ephemeral session overlay; durable learning remains in workspace files                  |

## Core workflow

1. Establish or read `MISSION.md`.
2. Use trusted sources from `RESOURCES.md`; surface gaps instead of guessing.
3. Teach one short, beautiful, mission-tied lesson.
4. Build storage strength with retrieval practice, spacing, and useful difficulty.
5. Promote demonstrated understanding into `learning-records/` and compressed references/glossary entries.
6. Use Pi tools only as helpers, never as substitutes for the workspace.

## Shortcuts

Pi packages do not ship static keybindings. `pi-teacher` registers shortcuts from `extension.ts`:

| Key  | Action                                    |
| ---- | ----------------------------------------- |
| `f6` | Show the core coaching principle          |
| `f7` | Show the active learner's session overlay |

## Quality

```bash
npm install
npm run check
```

Runs: typecheck → prettier → eslint → coverage → CRAP ≤ 5 → knip.

## Attribution

Derived from Matt Pocock's MIT-licensed `teach` skill. See [`NOTICE.md`](./NOTICE.md) and [`skills/pi-teacher/UPSTREAM.md`](./skills/pi-teacher/UPSTREAM.md).
