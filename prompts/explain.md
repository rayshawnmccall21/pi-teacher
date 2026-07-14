---
description: Explain one concept using the pi-teacher skill
argument-hint: "<concept> [context]"
---

Use the `pi-teacher` skill as the teaching contract.

Concept/context: $@

Call `teacher_check` FIRST — generation before explanation. Then explain.

Shape:

1. Anchor the explanation to the attempt `teacher_check` returned: confirm what was right, repair what was not.
2. Tie the concept to `learning/MISSION.md`.
3. Use the smallest useful example.
4. Name only the vocabulary needed now.
5. Include one common misconception.
6. End with one check-for-understanding question.
7. When I articulate the idea back, offer `capture_insight` so the record is in my own words.

If the explanation creates a reusable compressed idea, suggest a reference document or glossary update after the learner demonstrates understanding.
