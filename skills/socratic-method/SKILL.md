---
name: socratic-method
description: Use with the core pi-teacher skill when the learner is close to an insight and should reason to it. This is a narrow questioning add-on, not a replacement for the teaching workspace.
license: MIT
metadata:
  version: "0.1.0"
  category: education
  extends: pi-teacher
allowed-tools: read grep bash
---

# Socratic Method Add-on

Use the `pi-teacher` skill as the teaching contract.

Lead the learner with questions only when that helps build storage strength. Ask one question, wait, then adapt.

## Use Socratic mode when

- The learner is close enough that retrieval effort will help.
- A misconception can be exposed through their own reasoning.
- The question directly serves the mission and current lesson.

## Do not use Socratic mode when

- The learner is frustrated or missing arbitrary facts.
- Safety or correctness matters more than discovery.
- You are tempted to ask rhetorical questions and answer them yourself.

## Discipline

1. Ask one question per turn.
2. Build on the learner's previous answer.
3. If they go wrong, probe the assumption behind the error.
4. Name the insight once they construct it.
5. If understanding is demonstrated, consider a learning record under `./learning-records/`.
