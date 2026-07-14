---
description: Run retrieval practice using the pi-teacher skill
argument-hint: "<topic> [difficulty/context]"
---

Use the `pi-teacher` skill as the teaching contract.

Topic/context: $@

Run retrieval practice that builds storage strength, not fluency theater:

1. Choose topics: use the topic given, or pick due/weak topics from `teacher_report`.
2. Build 3–5 items with equally plausible, similar-length answer choices — no formatting clues.
3. Run them via `teacher_quiz` — never quiz in plain chat when the UI is available.
4. Act on the returned summary: reteach the weakest concept, or on demonstrated understanding suggest `capture_insight` (my words) and `teacher_card_add` for spaced repetition.
5. To leave behind a reusable retrieval drill, generate an interactive game with `teacher_game`.
