---
name: adaptive-learning
description: Use with the core pi-teacher skill when you need a compact depth ladder and in-session mastery overlay. This is an enhancement to pi-teacher, not a standalone teaching philosophy.
license: MIT
metadata:
  version: "0.1.0"
  category: education
  extends: pi-teacher
allowed-tools: read grep bash
---

# Adaptive Learning Add-on

Use the `pi-teacher` skill as the teaching contract.

This add-on only supplies Pi Teacher's lightweight session overlay:

1. Infer a depth level from evidence, not confidence: novice → apprentice → practitioner → expert.
2. Teach the next missing piece in the learner's zone of proximal development.
3. Use `teacher_progress` for ephemeral in-session mastery signals.
4. Promote durable understanding into `./learning-records/` only when the learner demonstrates it.
5. Keep `teacher_report` subordinate to the workspace files: `MISSION.md`, `RESOURCES.md`, `GLOSSARY.md`, `reference/`, `lessons/`, and `learning-records/`.

## Depth ladder

| Level        | Teaching shape                                                 |
| ------------ | -------------------------------------------------------------- |
| novice       | analogy, plain vocabulary, tiny example                        |
| apprentice   | worked example, guided practice, one new term at a time        |
| practitioner | realistic constraints, trade-offs, common failure modes        |
| expert       | edge cases, limits of the model, transfer to adjacent problems |

Do not use this add-on to bypass the upstream `teach` workflow. A beautiful, mission-tied lesson beats a clever explanation.
