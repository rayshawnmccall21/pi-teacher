# pi-teacher

A [pi](https://github.com/badlogic/pi-mono) package that turns any repo into an
evidence-based learning workspace. Derived from Matt Pocock's
[`teach`](https://github.com/mattpocock/skills/tree/main/skills/productivity/teach)
skill — mission-first teaching, durable lessons, storage strength — and extended
with runtime enforcement of the best-evidenced learning techniques: retrieval
practice, spaced repetition, self-explanation, deliberate practice with fading
scaffolds, learning-by-teaching, mastery gating, and confidence calibration.
The research behind every feature is in
[docs/learning-science-roadmap.md](./docs/learning-science-roadmap.md).

The source of truth for pedagogy is `skills/pi-teacher/SKILL.md`; every
extension, prompt, agent, and theme extends that skill, never replaces it.

## Load it in any repo

```bash
cd ~/my-repo                # any repo you want to learn in
pi -e /path/to/pi-teacher   # try without installing
# or: pi install /path/to/pi-teacher   (or npm:pi-teacher once published)
```

Then just ask pi to teach you something, or start with `/teach <topic>`.
Teaching mode switches on automatically once `learning/MISSION.md` exists
(or manually via `/teacher on`). Select the theme with `/settings` → `classroom`.

## Where everything reads and writes

The artifact map is explicit, injected into the agent's system prompt every
turn, and repeated in the skill, prompts, and tool descriptions. Loading the
package in any repo creates exactly two top-level entries, on demand:

**`learning/` — human learning artifacts (durable truth, yours):**

| Path                                     | Purpose                                                                            |
| ---------------------------------------- | ---------------------------------------------------------------------------------- |
| `learning/MISSION.md`                    | Why you are learning; grounds every lesson (MISSION-FORMAT.md)                     |
| `learning/RESOURCES.md`                  | Trusted knowledge sources + wisdom communities (RESOURCES-FORMAT.md)               |
| `learning/GLOSSARY.md`                   | Earned shared vocabulary (GLOSSARY-FORMAT.md); auto-harvested into the review deck |
| `learning/NOTES.md`                      | Teacher's scratchpad for your preferences                                          |
| `learning/lessons/NNNN-slug.html`        | Self-contained, beautiful lessons — the primary teaching unit                      |
| `learning/reference/*.html`              | Compressed cheat sheets designed for quick reference                               |
| `learning/learning-records/NNNN-slug.md` | Demonstrated-understanding records in _your own words_ (via `capture_insight`)     |
| `learning/assets/*`                      | Reusable lesson components; diagrams land in `learning/assets/diagrams/*.mmd`      |
| `learning/katas/<slug>/`                 | Deliberate-practice drills (failing test + stub) from `/kata`                      |

**`.pi-teacher/` — machine state (extension-owned; read via tools, never hand-edit):**

| Path                        | Purpose                                                             |
| --------------------------- | ------------------------------------------------------------------- |
| `.pi-teacher/profile.json`  | Learner profile (level, per-topic mastery), teaching mode, settings |
| `.pi-teacher/deck.json`     | Spaced-repetition deck (cards + review log)                         |
| `.pi-teacher/evidence.json` | Quiz/calibration evidence ledger                                    |

## What the extension does

### Tools (LLM-callable)

| Tool                 | What it does                                                                                                                                                                                                                                                                | Science                                               |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `teacher_explain`    | Builds a depth-targeted lesson brief tied to `learning/MISSION.md`                                                                                                                                                                                                          | ZPD / cognitive load                                  |
| `teacher_progress`   | Records a mastery gain for a topic; promotes the depth level at ≥80% average; feeds the difficulty governor                                                                                                                                                                 | Mastery learning                                      |
| `teacher_report`     | Full report: mastery ladder, governor dial, calibration lines, Brier score, due-card summary                                                                                                                                                                                | Formative assessment                                  |
| `teacher_quiz`       | **Interactive retrieval quiz** — MCQ via select dialog, free recall via input; asks your 1–5 confidence _before_ grading; recall graded by a side-channel LLM against rubric points; process-level feedback (never praise); results land in the evidence ledger and mastery | Retrieval practice + calibration + formative feedback |
| `teacher_check`      | **Generation gate** — captures your best guess _before_ the agent explains; the explanation then anchors to your attempt                                                                                                                                                    | Pretesting / generation effect                        |
| `capture_insight`    | Opens your editor so the learning record is written in _your_ words, then saves to `learning/learning-records/`                                                                                                                                                             | Self-explanation (Chi)                                |
| `teacher_card_add`   | Adds a retrieval card to the deck (with your consent) → `.pi-teacher/deck.json`                                                                                                                                                                                             | Spaced repetition                                     |
| `teacher_gate_check` | Reports whether a topic cleared the 80% mastery gate; the agent must call it before advancing                                                                                                                                                                               | Mastery gating (Bloom)                                |
| `mark_learner_files` | Declares files _you_ must write; the fading gate then blocks agent edits there                                                                                                                                                                                              | Worked examples → fading                              |
| `teacher_diagram`    | Saves a Mermaid diagram to `learning/assets/diagrams/` + returns lesson embed instructions                                                                                                                                                                                  | Dual coding                                           |
| `teacher_lesson`     | Writes a self-contained **interactive** lesson to `learning/lessons/NNNN-slug.html` (segmented steps, embedded retrieval check, optional quiz/match/flashcards/sim widgets) and ensures the shared `learning/assets/lesson.css` exists                                      | Multimedia + segmenting + retrieval                   |
| `teacher_game`       | Writes a standalone offline learning game (`quiz`/`match`/`flashcards`/`sim`) under `learning/lessons/` or `learning/assets/games/`                                                                                                                                         | Game-based active recall / discrimination             |

### Commands & shortcuts (learner-invoked)

| Command                                                           | What it does                                                                                                                                                                                                     |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/review` (or `f8`)                                               | Spaced-repetition loop over due cards: front → reveal → grade `again/hard/good/easy` (SM-2 intervals, FSRS-curve ordering)                                                                                       |
| `/teach-back <topic>`                                             | **Protégé mode** — you teach "Pip", a curious novice (side-channel LLM) who asks naive follow-ups and sometimes asserts a subtle misconception you must catch; a grader scores your teaching and updates mastery |
| `/socratic on\|off`                                               | Enforced Socratic contract: exactly one question per turn, no lecturing; each agent turn is checked, violations become next-turn corrections                                                                     |
| `/evidence`                                                       | Evidence-ledger digest + confidence-calibration lines (over/underconfidence per confidence level)                                                                                                                |
| `/teacher on\|off\|stats`                                         | Toggle teaching mode / show the full report                                                                                                                                                                      |
| `/coach` (or `f6`)                                                | One-line coaching principle; `f7` shows the learner report                                                                                                                                                       |
| `/quiz`, `/teach`, `/explain`, `/assess`, `/lesson-plan`, `/kata` | Prompt templates that drive the tools above (kata = deliberate-practice drill on your weakest topic)                                                                                                             |

### Always-on behavior (event hooks)

- **Self-describing system prompt** — every turn the agent receives: the
  feature map above, the full artifact map (verbatim from `src/paths.ts`),
  and live state (teaching mode, mastery ladder, gate policy, governor
  directive, evidence digest, due-card review debt, Socratic contract when on).
  The agent always knows what it can do and where things live.
- **Mastery gate** — asking to "move on" while your weakest topic is below 80%
  gets transformed: the tutor must offer the fastest path to clear the gate.
- **Fading gate (worked examples → independent practice)** — your depth level
  controls who types: novice = agent writes everything and narrates;
  apprentice = agent scaffolds, but edits to `mark_learner_files` paths are
  _blocked_ (completion problems); practitioner/expert = agent may only write
  inside `learning/` — you write the code. Blocks come with pedagogical
  redirects, and `learning/` + `.pi-teacher/` are never blocked.
- **Difficulty governor** — rolling success over recent outcomes steers a
  dial (easier/steady/harder) targeting ~80% success (Rosenshine), injected
  as a directive each turn.
- **`?why` / `?how` / `?what-if`** — type these as a message prefix and an
  editor opens for _your_ explanation first; the agent then responds
  contingently to your attempt (elaborative interrogation).
- **Prediction gate** — before running non-trivial commands in teaching mode,
  you're asked to predict the outcome; the agent must compare prediction vs
  reality and probe discrepancies (throttled, Esc to skip).
- **Recall gate** — after substantive work (≥2 tool calls, ≥30 min apart),
  a 30-second offer: "Quiz you briefly on what we just did?" → runs
  `teacher_quiz` on the load-bearing ideas.
- **Glossary auto-harvest** — new `learning/GLOSSARY.md` terms become
  review-deck cards automatically after each turn.
- **Widgets** — a mastery ladder + due-card widget above the editor and a
  status line, refreshed after every turn.

## Interactive lessons & games (visual + game-based learning)

`teacher_lesson` and `teacher_game` let the tutor generate rich, self-contained,
**offline** HTML on demand — extending Matt Pocock's single-file lesson contract
rather than replacing it. Everything is built by pure, tested string-builders in
`src/` (`lesson-template`, `quiz-widget`, `match-game`, `flashcard-widget`,
`sim-template`, `lesson-css`) with a single injection-safety layer
(`html-escape`: all dynamic values are HTML-escaped or JSON-embedded, so a
malicious term can't break out of the page).

Each generated artifact runs from `file://` with no network and no build step:

- **Interactive lesson** (`learning/lessons/NNNN-slug.html`) — a mission-tie
  banner (personalization), **segmented** learner-paced steps (Next/Back, focus
  management), an embedded **generate-before-reveal** retrieval check, an
  optional set of widgets, a single primary-source citation, related-lesson
  anchors, an "ask your tutor" reminder, and a `<progress>` bar. Links the shared
  `learning/assets/lesson.css` (Tufte-like, coherence-first, dark-mode, print,
  and `prefers-reduced-motion` aware).
- **Widgets / games** (embeddable, or standalone via `teacher_game`):
  - **quiz** — MCQ + free recall, **confidence captured before reveal**,
    response-specific process feedback (never color alone), keyboard-native,
    `aria-live`.
  - **match** — click-to-select term/definition matching for discrimination
    learning; the answer key lives only in the JSON payload (never inferable
    from DOM order); score + personal-best in `localStorage`.
  - **flashcards** — flip cards for active recall; the 3D flip is gated behind
    `prefers-reduced-motion: no-preference` with an instant fallback.
  - **sim** — slider-driven live visualization with a **predict-then-test**
    prompt before the sliders unlock; the compute expression is whitelist-
    validated (unsafe expressions are rejected, never evaluated).

The science behind each choice — dual coding, Mayer's multimedia principles,
game-based-learning meta-analyses, and the mechanics with the strongest evidence
for _learning_ (not just engagement) — is documented in
[docs/learning-science-roadmap.md](./docs/learning-science-roadmap.md).

## A session, end to end

1. `pi -e pi-teacher` in your repo → `/teach rust ownership`.
2. No mission yet → the tutor interviews you and writes `learning/MISSION.md`.
3. Before explaining borrowing (it's in your glossary), it calls
   `teacher_check` — you guess first, then get an explanation anchored to
   your gap.
4. The lesson lands at `learning/lessons/0001-ownership-basics.html`, ends
   with one `teacher_quiz` round (confidence-tagged), and your mastery/evidence
   update.
5. You articulate the insight → `capture_insight` opens your editor →
   `learning/learning-records/0001-ownership-is-move-by-default.md` in your words.
6. Next session: the widget says `due: 3` → `/review` runs the spaced cards;
   the system prompt carries your evidence digest, so the tutor re-tests
   exactly what you missed; `/teach-back ownership` clears the gate to
   apprentice.

## Architecture

| Component     | Location                                                                                                                 | Rule                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Core skill    | `skills/pi-teacher/SKILL.md`                                                                                             | canonical teaching contract (paths are explicit)                                                                |
| Format guides | `skills/pi-teacher/*-FORMAT.md`                                                                                          | durable workspace file formats                                                                                  |
| Add-on skills | `skills/adaptive-learning`, `skills/socratic-method`                                                                     | depth ladder + Socratic discipline (now runtime-enforced)                                                       |
| Engine        | `src/`                                                                                                                   | pure, fully-tested logic: scheduler, quiz, gate, governor, protege, evidence, socratic, harvest, records, paths |
| Interactive   | `src/` (`lesson-template`, `quiz-widget`, `match-game`, `flashcard-widget`, `sim-template`, `lesson-css`, `html-escape`) | pure HTML/CSS/JS string-builders for offline interactive lessons + games                                        |
| Adapters      | `ext/`                                                                                                                   | thin pi-SDK wiring: state, tools, interactions, hooks, persona, llm, widgets                                    |
| Entry point   | `extension.ts`                                                                                                           | wiring only                                                                                                     |
| Prompts       | `prompts/*.md`                                                                                                           | `/teach /explain /quiz /assess /lesson-plan /kata`                                                              |
| Agents        | `agents/*.md`                                                                                                            | `tutor`, `curriculum-designer`                                                                                  |
| Theme         | `themes/classroom.json`                                                                                                  | reading surface for lessons/references                                                                          |

The pure engine has no pi imports and no clock access (time is a parameter),
so all learning logic is deterministic and testable; `ext/` only does I/O and
dialog flows.

## Quality gates

```bash
npm install
npm run check
```

Runs: typecheck → prettier → eslint (strict) → vitest coverage (≥90%, currently
100% on `src/`) → CRAP ≤ 5 per function → knip.

Do not casually edit: `eslint.config.js`, `.prettierrc`, `.prettierignore`,
`scripts/crap-*.mjs`, `vitest.config.ts`, `knip.json`, `tsconfig.json`,
`tsconfig.test.json`, `CLAUDE.md`.

## Conventions

- Public functions need JSDoc with `@param`, `@returns`, `@example`.
- Max complexity 8, max cognitive 10, max 40 lines/function, max 250 lines/file, CRAP ≤ 5.
- Max 3 params/function; interfaces ≤ 15 fields, inline object types ≤ 8 fields.
- Relative TS imports use `.js` specifiers.
- Use TypeBox schemas and Pi `StringEnum` for enum strings.
- Keep prose changes short; put durable pedagogy in `skills/pi-teacher/SKILL.md`.

## Attribution

Teaching philosophy derived from Matt Pocock's MIT-licensed
[`teach` skill](https://github.com/mattpocock/skills/tree/main/skills/productivity/teach)
(see [`NOTICE.md`](./NOTICE.md) and `skills/pi-teacher/UPSTREAM.md`).
Learning-science sources are cited in
[docs/learning-science-roadmap.md](./docs/learning-science-roadmap.md).
