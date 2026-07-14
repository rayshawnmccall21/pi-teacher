# Learning-Science Roadmap for pi-teacher

Research synthesis (July 2026): what cognitive science says about learning/teaching,
and which pi extensions/components to build so pi-teacher makes you learn faster.
Produced via multi-agent research over the learning-science literature, the pi
extension API (verified against `@earendil-works/pi-coding-agent@0.80.3` local docs
and examples), this repo, and the pi package ecosystem.

---

## 1. The science: top 5 ways to learn, top 5 ways to teach

### Top 5 ways to LEARN (ranked by evidence)

| #   | Technique                                        | Mechanism                                                                                                                                              | Key evidence                                                                                                             |
| --- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | **Retrieval practice / active recall**           | Pulling knowledge from memory strengthens it far more than re-reading; also exposes what you don't know                                                | Roediger & Karpicke 2006 (61% vs 40% retention at 1 week); Dunlosky et al. 2013 "high utility"; meta g ≈ 0.50–0.61       |
| 2   | **Spaced / distributed practice**                | Gaps force partial forgetting → each re-retrieval is effortful → larger boost to long-term storage strength; optimal gap scales with retention horizon | Ebbinghaus 1885; Cepeda et al. 2006 (317 experiments); Dunlosky "high utility"; multiplies with #1 as _spaced retrieval_ |
| 3   | **Self-explanation & elaborative interrogation** | Generating "why/how" explanations integrates new material with prior knowledge and exposes illusions of understanding                                  | Chi 1989/1994; Bisra et al. 2018 meta g = 0.55 — _generating_ beats _receiving_ explanations                             |
| 4   | **Deliberate practice**                          | Structured practice at the edge of ability: specific goals, immediate feedback, drilling the weakest components                                        | Ericsson et al. 1993; Macnamara et al. 2014 (large but not sole factor)                                                  |
| 5   | **Learning by teaching (protégé effect)**        | Explaining to someone else forces organization, retrieval, elaboration; interactive teaching is strongest                                              | Kobayashi 2019 meta: g = 0.35 prepare-to-teach, g = 0.56 actually teaching; Fiorella & Mayer 2013/14                     |

Umbrella principle: **desirable difficulties** (Bjork) — effective techniques feel
harder and slower; fluent-feeling ones (rereading, highlighting) rate _low utility_.

### Top 5 ways to TEACH (ranked)

| #   | Technique                                                                              | Key evidence                                                                                      |
| --- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | **1-on-1 tutoring + mastery learning** (hold to threshold before advancing)            | Bloom 1984 "2-sigma"; VanLehn 2011 d ≈ 0.79 human / 0.76 ITS; Kulik 1990 mastery d ≈ 0.5          |
| 2   | **Formative assessment + timely process-level feedback** (task/process, never praise)  | Black & Wiliam 1998 (0.4–0.7); Hattie & Timperley 2007 d ≈ 0.7                                    |
| 3   | **Worked examples → fading** (cognitive load; completion problems; expertise-reversal) | Sweller 1988; d ≈ 0.5; Renkl & Atkinson 2003                                                      |
| 4   | **Scaffolding in the ZPD** ("I do, we do, you do"; ~80% success rate)                  | Vygotsky; Wood/Bruner/Ross 1976; Rosenshine 2012                                                  |
| 5   | **Socratic questioning / eliciting explanation**                                       | Chi et al. 2001 (tutors who only prompt do as well); ICAP (Chi & Wylie 2014); Freeman et al. 2014 |

The two lists are mirror images of the same mechanisms — the person doing the
cognitive work is the person doing the learning. Honorable mentions: interleaving
(g = 0.42), metacognitive calibration (EEF +7–8 months), pretesting/generation
effect (Kornell 2009), dual coding (Paivio/Mayer).

---

## 2. Extension proposals per technique

All proposals follow the repo's architecture rule: decision logic as pure functions
in `src/` (TDD, CRAP ≤ 5, 90% coverage), `extension.ts` a thin adapter. All UI
paths guard `ctx.hasUI` / `ctx.mode === "tui"` with dialog fallbacks (dialogs work
over RPC). The mid-turn ask-the-user tool pattern (tool `execute()` calls
`ctx.ui.select/input/editor` and returns the learner's answer to the LLM) is the
load-bearing primitive throughout — see `examples/extensions/question.ts`.

### 2.1 Retrieval practice + formative feedback

- **`teacher_quiz` — interactive retrieval-quiz engine (L, core).** LLM-callable
  tool; full-screen `ctx.ui.custom()` card (MCQ via SelectList, free recall via
  Editor). Answer key never enters the visible conversation until the learner
  commits. Free-recall graded by side-channel `complete()` from `pi-ai/compat`
  (rubric JSON, no praise, process-level feedback per item; each MCQ distractor
  carries a `whyWrong` misconception tag). Scorecard returns to the LLM →
  targeted remediation; `recordProgress`/`maybePromote` update mastery.
  Pure `src/quiz.ts`: `gradeMcq`, `parseRecallGrade`, `summariseQuiz`,
  `masteryGainFromScore`.
- **`recall-gate` — post-task "quiz me on what we just did" (M).** `agent_end`
  hook: after a substantive run, timed `ctx.ui.confirm` (10s countdown, defaults
  to skip, cooldown throttle) offers 2–3 retrieval questions generated
  side-channel from the actual transcript; runs through the quiz engine. Turns
  "I watched pi do it" into "I can do it next week."
- **`predict_first` / `teacher_check` — recall gate before answers (S, ship first).**
  When you ask about something already in `learning-records/`/`GLOSSARY.md`, a
  tool prompts "best guess — what's the mechanism?" before pi answers; pi then
  anchors its explanation to your attempt (confirm right, correct wrong, fill the
  gap). Generation effect + truly contingent feedback in ~25 lines.
- **`evidence-ledger` — persistent formative-assessment record (M).** Every quiz
  item lands in `.pi/pi-teacher/evidence.json` + `pi.appendEntry`. Footer status
  (`closures ▮▮▮▯ 3/4 · weak: loop-capture`), `/evidence` widget ranked by
  weakest evidence, `before_agent_start` injects a ≤10-line digest so next
  session's tutor re-tests exactly what you missed (successive relearning).
  Rewrite `prompts/assess.md` to start from evidence, not self-report.

### 2.2 Spaced repetition (persists across sessions)

- **`spaced-scheduler` — pure card store + scheduler in `src/scheduler.ts` (M).**
  Deck at `.pi/teacher/deck.json` (cards + append-only reviewLog). SM-2-derived
  expanding intervals + FSRS retrievability curve `R(t,S) = (1+t/(9S))^-1` for
  due-queue ordering (most-forgotten first). Full FSRS deferred: 17 weights need
  hundreds of logged reviews — but see prior art below: **use `ts-fsrs` if/when
  upgrading** (pi-dedumbify already does). All functions take `now: Date` —
  deterministic tests.
- **`review-deck` — session_start nudge + `/review` (M).** Widget above editor:
  `📚 review: 7 due (3 overdue) · /review`. One card at a time: front → reveal →
  self-grade Again/Hard/Good/Easy. Atomic deck write per grade. `f8` shortcut.
  The session boundary itself becomes the spacing event — no separate app,
  which is where SRS adherence usually dies.
- **`card-harvester` — auto-cards from the workspace (S–M).** New `GLOSSARY.md`
  terms become definition cards deterministically (format is rigid — no LLM
  needed); new `learning-records/*.md` trigger a `teacher_card_add` tool call
  where the tutor drafts one relapse-detection question and the learner approves
  via `ctx.ui.confirm`. Cards enter the schedule at the moment of _demonstrated_
  understanding — exactly when the forgetting curve starts. Handles record
  supersession (suspend linked card).
- **`spacing-persona` — interleaved ambient review (S).** `before_agent_start`
  injects top-3 due cards (~200 tokens, suppressed when none due): "pose ONE as
  a retrieval question at a natural pause." Old material resurfaces inside new
  contexts (interleaving + contextual variation), and it works headless.

### 2.3 Self-explanation + Socratic dialogue

- **`predict-then-run` — prediction gate on agent actions (M).** In teaching
  mode, before pi runs a command/edit, `tool_call` hook asks you to predict the
  outcome (select from LLM-generated foils or type your own; Esc skips;
  throttled per command-kind). `tool_result` hook appends a `<prediction>` block
  so pi opens by comparing prediction vs reality and asks you to explain any
  gap. Pretesting + self-explanation on authentic work.
- **`?why` — elaborative-interrogation interceptor (S).** `input` event hook:
  `?why`/`?how`/`?what-if …` opens an editor first — "write your best current
  explanation" — then transforms the message so pi responds contingently to
  your attempt and ends with one probe. Bare `?why` targets the last thing pi
  did/said.
- **`socratic-gate` — enforced Socratic mode (M/L).** `/socratic on`: hard
  persona injection (exactly ONE question, no lectures, build on the learner's
  verbatim last answer), `agent_end` grader (cheap structural pre-checks, LLM
  only for ambiguous cases) writes violations that become corrective preambles
  next turn. Streak widget. `just tell me` escape hatch (frustration guard from
  the skill). Turns `skills/socratic-method/SKILL.md` prose into mechanics —
  LLMs are constitutionally explainers; prose discipline decays, loops don't.
- **`capture_insight` — learner-authored learning records (S, build first).**
  Tool opens _your_ editor pre-filled with _your_ words when you articulate an
  insight; you refine; it lands as `learning-records/NNNN-slug.md` per the
  format doc. Chi 1994: the benefit lives in the learner generating the
  explanation — a tutor-written summary forfeits it. This is the missing
  mechanical bridge that three existing prose instructions rely on.

### 2.4 Deliberate practice + worked examples/fading + ZPD

Spine idea: **the depth ladder becomes a control signal, not a label** — it
decides who is allowed to type.

- **`fading-gate` (M, core).** novice: pi writes everything, narrating (live
  worked example). apprentice: pi scaffolds + tests, then `tool_call` blocks its
  own edits on learner-owned files/holes (`mark_learner_files` tool) — the
  block `reason` redirects the model into hinting (completion problems).
  practitioner: `setActiveTools` removes write/edit on src entirely — pi
  reviews only. expert: counter-questions and edge cases. Expertise-reversal
  handled structurally: guidance becomes physically unavailable. Status widget
  makes the contract visible so blocks never feel like bugs.
- **`kata-forge` (L).** `/kata` picks your _weakest_ topic (argmin mastery,
  recency-weighted — never your favorite), generates a self-contained drill
  (failing test + stub sized to your level) side-channel into
  `.pi/teacher/katas/`; `/kata check` grades tests + rubric, diagnoses the
  failing sub-skill; `/kata again` regenerates a surface-variant of the same
  deep structure. All four Ericsson criteria, mechanically.
- **`you-try-first` (L).** Task issued → checkpoint label → you attempt (gated
  per level) → `/reveal` forks the session tree at the checkpoint, pi solves on
  its own branch, then renders an annotated side-by-side diff of your attempt vs
  its model solution. Productive failure → worked example with a gap to fill.
  Engineering subtlety: branches share one working tree — stash patches per
  branch in `.pi/teacher/attempts/`.
- **`80% governor` (S/M).** Rolling success window per topic (last 8 outcomes
  from quizzes/katas/attempts); control loop keeps challenge near Rosenshine's
  ~80% success rate by tuning hint budget, kata size, scaffold density (with
  hysteresis). Gate sets the _mode_; governor tunes _intensity within the mode_.
  Also centralizes `gainFromOutcome` so mastery gains stop being magic numbers.

### 2.5 Learning-by-teaching + mastery gating

- **`/teach-back` — protégé mode (L, flagship).** "Pip", a curious novice
  student run entirely side-channel (`complete()` + local messages array — main
  context never polluted), asks you to explain what you just learned, asks
  naive follow-ups, gets confused at your gaps. A grader then scores the
  explanation (correctness, completeness, example quality, handling of Pip's
  confusion) → `recordProgress` with _measured_ gain (fixes today's
  self-reported gains). One compact summary handed back to the tutor.
- **`mastery-gate` + ladder widget (S/M, build first).** `PROMOTION_THRESHOLD`
  exists but blocks nothing. `input` hook: advancing topics below 80% gets a
  `[MASTERY GATE]` transform — tutor must offer the fastest path to clear it
  instead. `teacher_gate_check` tool for the tutor/subagents. Always-visible
  ladder widget (`closures ▓▓▓▓▓▓▓░░ 72%`). Fixes profile persistence via
  `appendEntry` + `session_start` replay.
- **`feynman-record` pipeline (S).** Teach-back ≥ 80% → your explanation is
  distilled (preserving your phrasing) into a learning record with an Evidence
  section citing the teach-back; you confirm/edit before write. The workspace's
  demonstrated-understanding artifact gets its strongest producer.
- **`misconception-injector` (S).** Pip occasionally asserts something subtly
  wrong, confidently. Catch it → mastery bonus + record-worthy correction.
  Endorse it → gain capped, open misconception recorded, tutor told to reteach.
  Deepest ICAP tier (evaluation), and regression-testing for old misconceptions.

### 2.6 Bonus techniques (honorable mentions)

- **`calibrate` — confidence-calibration layer (M, highest-value bonus).**
  Before any answer reveal: "how sure are you? 1–5" (`ctx.ui.select`; captured
  from the _user_, never guessed by the model). Pure Brier-score math in
  `src/calibration.ts`; widget shows per-confidence-bin gaps
  (`conf 5: 71% correct — overconfident ▼`). The fluency illusion made visible.
- **`pretest` gate (S–M).** Persona rule: before explaining any topic with
  `attempts === 0`, call `teacher_pretest` for a best-guess first; the guess is
  quoted into the lesson and the learning record ("initial model → corrected
  model"). Overlaps `predict_first`/`predict-then-run` — implement as ONE
  generation-gate primitive with three triggers (question asked / new topic /
  agent action).
- **`interleave` — review queue mixer (S).** `teacher_review_queue` tool:
  constrained deterministic shuffle of due topics — no two consecutive items
  same topic, adjacent items preferentially _confusable_ pairs (discriminative
  contrast). Plugs into `/quiz` and `/review`.
- **`dual-code` — diagrams in lessons (M–L).** `teacher_diagram` tool: Mermaid →
  workspace `assets/diagrams/*.png` (via `mmdc` when present) rendered inline in
  image-capable terminals (`Image`/`encodeKitty`/`imageFallback` verified in
  pi-tui), ASCII fallback otherwise; Mermaid-in-HTML for `lessons/*.html`
  (ship this tier first — zero native deps).

---

## 3. Prior art (pi ecosystem scan)

| Package                            | Relevance                                                                                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **pi-quiz** (active)               | Stateless "quiz my repo/docs"; borrow snippet-anchored questions + wrap-up report. Don't duplicate.                                                                                   |
| **@majorgilles/pi-learning-tutor** | Goal-overlay widget + blocks AI-authored edits — validates the fading-gate stance; study its review-loop prompts.                                                                     |
| **teach-me**                       | Sibling of our upstream (Pocock grill-me); borrow "unknown unknowns" tracking. Skills-only.                                                                                           |
| **pi-dedumbify**                   | Executable SRS cards graded by real tests, **FSRS via `ts-fsrs`**, Again/Hard/Good/Easy overlay. Use `ts-fsrs` rather than rebuilding scheduling; its 1–4 grading UX is the template. |

No one owns "durable mission-based human tutoring with a mastery model" — that is
pi-teacher's niche. Unclaimed ground across the ecosystem: calibration,
pretesting, interleaving, dual coding, mastery gating, protégé mode.

Reusable shipped-example patterns: `question.ts` (mid-turn ask-user tool + custom
component), `questionnaire.ts` (multi-question wizard), `qna.ts` (side-channel
`complete()` + BorderedLoader), `todo.ts` (appendEntry persistence + replay),
`timed-confirm.ts`, `message-renderer.ts`.

---

## 4. Unified architecture + build order

Consolidations across the proposals (avoid three implementations of the same idea):

1. **One persistence layer**: `.pi/teacher/` directory — `profile.json` (learner
   profile), `deck.json` (SRS), `evidence.json` (quiz ledger), `katas/`,
   `attempts/` — mirrored into sessions via `appendEntry` for branch-safe replay.
2. **One generation-gate primitive** ("attempt before receiving"): three triggers
   — question about known material (`predict_first`), brand-new topic
   (`pretest`), agent about to act (`predict-then-run`).
3. **One quiz runner** (`teacher_quiz`'s `runQuiz`) consumed by `/quiz`,
   `recall-gate`, `/review deep`, kata rubric checks; **one grading path**
   (`teacher_review_grade` semantics) feeding scheduler + evidence + governor.
4. **One outcome bus**: quiz scores, kata grades, attempt verdicts, teach-back
   grades all flow through `gainFromOutcome` → `recordProgress` → `maybePromote`
   → governor dial → fading gate.

Recommended build order (S-sized proofs first, each phase independently useful):

| Phase                 | Items                                                                                                                                   | Why                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1. Quick wins (S)     | `capture_insight`, `predict_first`/generation gate, `mastery-gate` + widget + profile persistence, `?why`                               | Prove the mid-turn ask-user pattern; activate the dormant mastery primitive; biggest pedagogy-per-line |
| 2. Core engines (M/L) | `teacher_quiz` runner, `spaced-scheduler` (+`ts-fsrs` decision), `review-deck`                                                          | Everything downstream consumes these                                                                   |
| 3. Habit loops (M)    | `recall-gate`, `card-harvester`, `evidence-ledger`, `calibrate`, `interleave`, `spacing-persona`                                        | Compounding daily-use value                                                                            |
| 4. Deep modes (L)     | `fading-gate` + `80% governor`, `/teach-back` + `feynman-record` + `misconception-injector`, `kata-forge`, `you-try-first`, `dual-code` | Flagship experiences                                                                                   |

All phases: Red/Green TDD on pure `src/` modules first (`quiz.ts`, `scheduler.ts`,
`gate.ts`, `governor.ts`, `protege.ts`, `calibration.ts`, `interleave.ts`,
`harvest.ts`, `records.ts` …), thin adapters in `extension.ts`, `npm run check`
before finishing, quality-gate configs untouched.

Note on package specifiers: this repo's peerDeps use `@mariozechner/pi-coding-agent`
/`@mariozechner/pi-ai`; the globally installed CLI is the `@earendil-works`
publish — the API surface is identical; keep imports consistent with `extension.ts`.
