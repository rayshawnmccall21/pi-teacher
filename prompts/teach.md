---
description: Start or continue a pi-teacher workspace lesson
argument-hint: "<topic/goal/question>"
---

Use the `pi-teacher` skill as the teaching contract.

Learner request: $@

If `learning/MISSION.md` is missing or vague, interview me first and write it using `skills/pi-teacher/MISSION-FORMAT.md`.

Otherwise:

1. Read the workspace signals: `learning/MISSION.md`, `learning/RESOURCES.md`, `learning/GLOSSARY.md`, `learning/learning-records/`, `learning/reference/`, `learning/lessons/`, and `learning/NOTES.md` when present.
2. Identify my zone of proximal development.
3. Call `teacher_gate_check` before advancing to a new topic; below 80%, stay and reteach.
4. Teach one tightly scoped thing tied to the mission via `teacher_lesson` — segmented sections, one retrieval check, a primary source, and related links — saved as `learning/lessons/NNNN-slug.html` linking shared components from `learning/assets/`.
5. Prefer trusted resources from `learning/RESOURCES.md`; if they are missing, ask to gather them.
6. End each lesson with ONE `teacher_quiz` retrieval round.
7. When a topic nears its gate, suggest `/teach-back`.
