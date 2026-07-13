# pi-teacher

Adaptive teaching package for [Pi](https://github.com/badlogic/pi-mono). Turns the agent into a tutor that **evolves to fit each student** — probes their level, layers explanations to match, tracks per-topic mastery, and promotes depth as understanding solidifies.

This is a **Pi package**: a single bundle carrying extensions, skills, prompt templates, themes, and subagents — everything needed to teach, loaded in one flag.

## What's inside

| Component                      | What it does                                                                                               |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| **Extension** (`extension.ts`) | Registers teaching tools, a `/coach` command, keyboard shortcuts, and injects the adaptive-teacher persona |
| **Engine** (`src/`)            | Pure mastery-tracking + depth-laddering logic, fully tested                                                |
| **Skills** (`skills/`)         | `adaptive-learning` (layered explanation), `socratic-method` (guided questioning)                          |
| **Prompts** (`prompts/`)       | `/explain`, `/quiz`, `/assess`                                                                             |
| **Theme** (`themes/`)          | `classroom` — calm, paper-warm surface for focused reading                                                 |
| **Subagents** (`agents/`)      | `tutor` (1:1 instructor), `curriculum-designer` (builds tailored learning paths)                           |

## Load it

```bash
# local development — run from inside the repo:
pi -e .
# or just `pi` (the .pi/extensions/ shim auto-loads it)

# once published to npm:
pi -e npm:pi-teacher
```

Select the theme with `/settings` → `classroom`.

## The model

A learner carries a **depth level** — `novice → apprentice → practitioner → expert` — and per-topic **mastery** in `[0,1]`.

- Teaching records mastery via the `teacher_progress` tool.
- When average mastery across topics clears **0.8**, the level promotes.
- Explanations are scaffolded to the current level: analogy + vocabulary + minimal example at the low end; assumptions, trade-offs, and failure modes at the high end.

Three tools drive it:

| Tool               | Purpose                                                   |
| ------------------ | --------------------------------------------------------- |
| `teacher_explain`  | Builds a layered teaching brief for a concept             |
| `teacher_progress` | Records a learning event; updates mastery and may promote |
| `teacher_report`   | Summarises the learner's level and per-topic mastery      |

## Quality gates

This repo ships the strict `pi-package-template` quality chain:

```bash
npm install
npm run check     # typecheck → prettier → eslint → coverage → CRAP ≤ 5 → knip
```

- Red/Green TDD: tests live next to source (`src/foo.ts` → `src/foo.test.ts`).
- `extension.ts` is a thin adapter over the pure engine in `src/`.

See [`AGENTS.md`](./AGENTS.md) for the full component map and contributor rules.

## Structure

```
pi-teacher/
├── extension.ts          # Pi entry: tools, commands, shortcuts, persona
├── src/                  # pure teaching engine + tests
├── skills/               # adaptive-learning, socratic-method
├── prompts/              # explain, quiz, assess
├── themes/               # classroom
├── agents/               # tutor, curriculum-designer
├── quality/              # CRAP baseline
├── scripts/              # CRAP report + ratchet
└── .pi/extensions/       # dev shim + quality guard
```

## License

MIT
