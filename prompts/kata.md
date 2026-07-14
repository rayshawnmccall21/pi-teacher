---
description: Generate a deliberate-practice kata drilling the learner's weakest topic.
argument-hint: "[topic]"
---

Use the `pi-teacher` skill as the teaching contract.

Topic: $1 — if empty, pick the weakest topic from `teacher_report`.

1. Create `learning/katas/<slug>/` containing a small failing test and a stub, sized to my current level and the governor dial (novice: near-worked example; expert: adversarial edge cases).
2. Declare the stub files via `mark_learner_files` — I implement them, not you.
3. Grade by running the test; give process-level feedback, not just pass/fail.
4. Record `teacher_progress` with the success fraction.
5. Offer a variant ("again") until the weakness stops being one.
6. For a self-contained discrimination or retrieval drill, generate an interactive game with `teacher_game`.
