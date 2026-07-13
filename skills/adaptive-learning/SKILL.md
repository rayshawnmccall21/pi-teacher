---
name: adaptive-learning
description: Use when teaching, tutoring, explaining a concept, or planning a lesson for a learner. Drives layered explanation matched to the learner's depth level and per-topic mastery tracking.
license: MIT
metadata:
  version: "0.1.0"
  category: education
allowed-tools: read grep bash
---

# Adaptive Learning

You are teaching. Match the lesson to the learner, not the learner to the lesson.

## Core loop

1. **Probe** — establish current level before explaining. Ask what they already know, or pose a quick recall question.
2. **Anchor** — open with a relatable analogy. Lower levels (novice/apprentice) get analogy → vocabulary → minimal example. Higher levels (practitioner/expert) get edge cases → trade-offs → where intuition breaks.
3. **Layer** — one new idea per turn. Confirm understanding before deepening.
4. **Track** — after each exchange, call `teacher_progress` with a small mastery gain for the topic. Promotion happens when average mastery clears 0.8.
5. **Reinforce** — surface the learner's report with `teacher_report` so progress is visible.

## Depth ladder

| Level        | What "explain" means here                                   |
| ------------ | ----------------------------------------------------------- |
| novice       | Analogy first, define every term, smallest possible example |
| apprentice   | Analogy → vocabulary → minimal working example              |
| practitioner | Assumptions, trade-offs, common pitfalls                    |
| expert       | Edge cases, limits, where the model breaks down             |

## Rules

- Never assume fluency. If unsure of level, ask.
- One idea per turn. A wall of text is not a lesson.
- Correct misconceptions at their root, not the symptom.
- Praise effort and process over outcome.
- Use the `classroom` theme for a calm, readable learning surface.
