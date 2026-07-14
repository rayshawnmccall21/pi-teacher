/**
 * Filesystem layout for the pi-teacher workspace.
 *
 * Single source of truth for WHERE pi-teacher reads and writes. The extension
 * system prompt, the tools, and the README all derive their artifact map from
 * this module. Pure string joins only — no `node:path` — so the layout stays
 * deterministic and identical across platforms.
 *
 * @packageDocumentation
 */

/** Human-facing learning workspace directory, relative to the repo/cwd where pi runs. */
export const LEARNING_DIR = "learning";

/** Machine state directory holding pi-teacher's JSON overlays. */
export const STATE_DIR = ".pi-teacher";

/** Resolved locations of every pi-teacher artifact under one workspace root. */
export interface WorkspacePaths {
  /** Why the learner is learning; grounds every lesson (learning/MISSION.md). */
  mission: string;
  /** Trusted sources plus communities to learn with (learning/RESOURCES.md). */
  resources: string;
  /** Shared vocabulary earned so far (learning/GLOSSARY.md). */
  glossary: string;
  /** Scratchpad of learner preferences and working notes (learning/NOTES.md). */
  notes: string;
  /** Directory of NNNN-slug.html lessons (learning/lessons). */
  lessonsDir: string;
  /** Directory of cheat-sheet HTML references (learning/reference). */
  referenceDir: string;
  /** Directory of NNNN-slug.md demonstrated-understanding records (learning/learning-records). */
  recordsDir: string;
  /** Directory of shared lesson components (learning/assets). */
  assetsDir: string;
  /** Directory of deliberate-practice drills (learning/katas). */
  katasDir: string;
  /** Learner profile plus settings (.pi-teacher/profile.json). */
  profile: string;
  /** Spaced-repetition deck (.pi-teacher/deck.json). */
  deck: string;
  /** Quiz and calibration evidence ledger (.pi-teacher/evidence.json). */
  evidence: string;
}

/** Prefix that marks an explicitly relative path. */
const DOT_SLASH = "./";

/**
 * Strips a `./` prefix and any trailing slash from a path.
 *
 * @param path - Raw path text to normalise.
 *
 * @returns The path without a leading `./` or trailing `/`.
 *
 * @example
 * normalise("./learning/") returns `"learning"`.
 */
function normalise(path: string): string {
  const withoutDot = path.startsWith(DOT_SLASH) ? path.slice(DOT_SLASH.length) : path;
  return withoutDot.endsWith("/") ? withoutDot.slice(0, -1) : withoutDot;
}

/**
 * Joins an artifact path onto the workspace root with a `/` separator.
 *
 * @param root - Workspace root, possibly empty or with a trailing slash.
 * @param relative - Artifact path relative to the root.
 *
 * @returns The joined path, or `relative` unchanged when the root is empty.
 *
 * @example
 * joinRoot("/repo/", "learning") returns `"/repo/learning"`.
 */
function joinRoot(root: string, relative: string): string {
  const base = root.endsWith("/") ? root.slice(0, -1) : root;
  return base.length > 0 ? `${base}/${relative}` : relative;
}

/**
 * Resolves every pi-teacher artifact location under a workspace root.
 *
 * A trailing `/` on the root is stripped; an empty root yields paths relative
 * to the cwd where pi runs.
 *
 * @param root - Workspace root directory (repo/cwd), or "" for relative paths.
 *
 * @returns The full {@link WorkspacePaths} map for that root.
 *
 * @example
 * workspacePaths("/repo").mission returns `"/repo/learning/MISSION.md"`.
 */
export function workspacePaths(root: string): WorkspacePaths {
  return {
    mission: joinRoot(root, `${LEARNING_DIR}/MISSION.md`),
    resources: joinRoot(root, `${LEARNING_DIR}/RESOURCES.md`),
    glossary: joinRoot(root, `${LEARNING_DIR}/GLOSSARY.md`),
    notes: joinRoot(root, `${LEARNING_DIR}/NOTES.md`),
    lessonsDir: joinRoot(root, `${LEARNING_DIR}/lessons`),
    referenceDir: joinRoot(root, `${LEARNING_DIR}/reference`),
    recordsDir: joinRoot(root, `${LEARNING_DIR}/learning-records`),
    assetsDir: joinRoot(root, `${LEARNING_DIR}/assets`),
    katasDir: joinRoot(root, `${LEARNING_DIR}/katas`),
    profile: joinRoot(root, `${STATE_DIR}/profile.json`),
    deck: joinRoot(root, `${STATE_DIR}/deck.json`),
    evidence: joinRoot(root, `${STATE_DIR}/evidence.json`),
  };
}

/**
 * Builds the human-readable artifact map injected verbatim into the agent
 * system prompt and the README.
 *
 * One line per artifact — every {@link WorkspacePaths} entry plus a purpose
 * line each for {@link LEARNING_DIR} and {@link STATE_DIR} — stating exactly
 * what is read from and written to that location.
 *
 * @param root - Workspace root directory, or "" for relative paths.
 *
 * @returns One descriptive line per artifact, in stable order.
 *
 * @example
 * artifactMapLines("") includes the line "learning/MISSION.md — READ+WRITE:
 * the learner's mission; ground every lesson in it.".
 */
export function artifactMapLines(root: string): string[] {
  const paths = workspacePaths(root);
  const learningDir = joinRoot(root, LEARNING_DIR);
  const stateDir = joinRoot(root, STATE_DIR);
  return [
    `${learningDir}/ — READ+WRITE: the human-facing learning workspace; every durable teaching artifact lives here.`,
    `${stateDir}/ — READ+WRITE: pi-teacher machine state; JSON overlays only, never lesson prose.`,
    `${paths.mission} — READ+WRITE: the learner's mission; ground every lesson in it.`,
    `${paths.resources} — READ+WRITE: trusted sources and communities; prefer these over parametric knowledge.`,
    `${paths.glossary} — READ+WRITE: shared vocabulary earned so far; adhere to it in every lesson.`,
    `${paths.notes} — READ+WRITE: learner-preference scratchpad; consult it before designing a lesson.`,
    `${paths.lessonsDir}/ — WRITE: NNNN-slug.html lessons, one self-contained teaching unit each.`,
    `${paths.referenceDir}/ — READ+WRITE: cheat-sheet HTML references, the compressed essence of lessons.`,
    `${paths.recordsDir}/ — READ+WRITE: NNNN-slug.md demonstrated-understanding records; read them to find the zone of proximal development.`,
    `${paths.assetsDir}/ — READ+WRITE: shared lesson components; reuse them before authoring new ones.`,
    `${paths.katasDir}/ — READ+WRITE: deliberate-practice drills for spaced skill work.`,
    `${paths.profile} — READ+WRITE: learner profile and settings JSON.`,
    `${paths.deck} — READ+WRITE: spaced-repetition deck JSON.`,
    `${paths.evidence} — READ+WRITE: quiz and calibration evidence ledger JSON.`,
  ];
}

/**
 * Tests whether a path sits at or under one of the two writable directories.
 *
 * @param candidate - Normalised path relative to the root.
 * @param dir - Directory name to test against.
 *
 * @returns `true` when `candidate` equals `dir` or is nested inside it.
 *
 * @example
 * startsWithDir("learning/NOTES.md", "learning") returns `true`.
 */
function startsWithDir(candidate: string, dir: string): boolean {
  return candidate === dir || candidate.startsWith(`${dir}/`);
}

/**
 * Reports whether a path lies inside the pi-teacher learning area.
 *
 * The learning area is `<root>/learning` plus `<root>/.pi-teacher`. Both the
 * root and the path have `./` prefixes and trailing slashes normalised away;
 * the root prefix is then stripped so absolute-style and relative paths are
 * both handled by simple prefix comparison.
 *
 * @param root - Workspace root directory, or "" for a cwd-relative check.
 * @param path - Candidate path, absolute-style or relative.
 *
 * @returns `true` when the path is inside the learning or state directory.
 *
 * @example
 * isWithinLearningArea("/repo", "/repo/learning/lessons/0001-intro.html") returns `true`.
 */
export function isWithinLearningArea(root: string, path: string): boolean {
  const base = normalise(root);
  const target = normalise(path);
  const relative =
    base.length > 0 && target.startsWith(`${base}/`) ? target.slice(base.length + 1) : target;
  return startsWithDir(relative, LEARNING_DIR) || startsWithDir(relative, STATE_DIR);
}
