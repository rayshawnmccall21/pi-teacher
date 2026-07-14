import { describe, expect, it } from "vitest";
import {
  LEARNING_DIR,
  STATE_DIR,
  workspacePaths,
  artifactMapLines,
  isWithinLearningArea,
  type WorkspacePaths,
} from "../src/paths.js";

describe("directory constants", () => {
  it("exposes the human-facing learning directory", () => {
    expect(LEARNING_DIR).toBe("learning");
  });

  it("exposes the machine state directory", () => {
    expect(STATE_DIR).toBe(".pi-teacher");
  });
});

describe("workspacePaths", () => {
  it("returns relative paths for an empty root", () => {
    const paths = workspacePaths("");
    expect(paths.mission).toBe("learning/MISSION.md");
    expect(paths.resources).toBe("learning/RESOURCES.md");
    expect(paths.glossary).toBe("learning/GLOSSARY.md");
    expect(paths.notes).toBe("learning/NOTES.md");
    expect(paths.lessonsDir).toBe("learning/lessons");
    expect(paths.referenceDir).toBe("learning/reference");
    expect(paths.recordsDir).toBe("learning/learning-records");
    expect(paths.assetsDir).toBe("learning/assets");
    expect(paths.katasDir).toBe("learning/katas");
    expect(paths.profile).toBe(".pi-teacher/profile.json");
    expect(paths.deck).toBe(".pi-teacher/deck.json");
    expect(paths.evidence).toBe(".pi-teacher/evidence.json");
  });

  it("prefixes every path with the root", () => {
    const paths = workspacePaths("/repo");
    expect(paths.mission).toBe("/repo/learning/MISSION.md");
    expect(paths.recordsDir).toBe("/repo/learning/learning-records");
    expect(paths.deck).toBe("/repo/.pi-teacher/deck.json");
  });

  it("strips a trailing slash from the root", () => {
    const withSlash = workspacePaths("/repo/");
    const without = workspacePaths("/repo");
    expect(withSlash).toEqual(without);
  });
});

describe("artifactMapLines", () => {
  it("covers every workspace path plus both top-level directories", () => {
    const root = "/repo";
    const lines = artifactMapLines(root);
    const paths = workspacePaths(root);
    const expectedLineCount = Object.keys(paths).length + 2;
    expect(lines).toHaveLength(expectedLineCount);
    const values: string[] = Object.values(paths);
    for (const value of values) {
      expect(lines.some((line) => line.startsWith(value))).toBe(true);
    }
    expect(lines.some((line) => line.startsWith("/repo/learning/ "))).toBe(true);
    expect(lines.some((line) => line.startsWith("/repo/.pi-teacher/ "))).toBe(true);
  });

  it("labels every line with read/write access and a purpose", () => {
    for (const line of artifactMapLines("/repo")) {
      expect(line).toContain(" — ");
      expect(line).toMatch(/READ|WRITE/);
    }
  });

  it("describes the mission artifact for the system prompt", () => {
    const lines = artifactMapLines("");
    const mission = lines.find((line) => line.startsWith("learning/MISSION.md"));
    expect(mission).toContain("READ+WRITE");
    expect(mission).toContain("mission");
  });

  it("uses relative paths when the root is empty", () => {
    const lines = artifactMapLines("");
    expect(lines.some((line) => line.startsWith("learning/ "))).toBe(true);
    expect(lines.every((line) => !line.startsWith("/"))).toBe(true);
  });
});

describe("isWithinLearningArea", () => {
  it("accepts paths inside the learning directory", () => {
    expect(isWithinLearningArea("/repo", "/repo/learning/lessons/0001-intro.html")).toBe(true);
  });

  it("accepts paths inside the state directory", () => {
    expect(isWithinLearningArea("/repo", "/repo/.pi-teacher/deck.json")).toBe(true);
  });

  it("accepts the learning directory itself", () => {
    expect(isWithinLearningArea("/repo", "/repo/learning")).toBe(true);
  });

  it("rejects paths outside both directories", () => {
    expect(isWithinLearningArea("/repo", "/repo/src/index.ts")).toBe(false);
  });

  it("rejects sibling names that merely share the prefix", () => {
    expect(isWithinLearningArea("/repo", "/repo/learning-notes.md")).toBe(false);
  });

  it("normalises ./ prefixes and trailing slashes", () => {
    expect(isWithinLearningArea("", "./learning/GLOSSARY.md")).toBe(true);
    expect(isWithinLearningArea("/repo/", "/repo/learning/NOTES.md")).toBe(true);
    expect(isWithinLearningArea("./", "learning/NOTES.md")).toBe(true);
  });

  it("treats relative paths against a non-empty root", () => {
    expect(isWithinLearningArea("/repo", "learning/MISSION.md")).toBe(true);
    expect(isWithinLearningArea("/repo", "src/index.ts")).toBe(false);
  });

  it("rejects paths in an unrelated root", () => {
    expect(isWithinLearningArea("/repo", "/other/learning/MISSION.md")).toBe(false);
  });
});

describe("WorkspacePaths type", () => {
  it("is assignable from workspacePaths output", () => {
    const paths: WorkspacePaths = workspacePaths("/repo");
    expect(Object.keys(paths)).toHaveLength(12);
  });
});
