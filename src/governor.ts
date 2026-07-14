/**
 * Rosenshine ~80% success-rate control loop for pi-teacher.
 *
 * Practice outcomes feed a rolling success rate; the governor turns that rate
 * into a difficulty dial (easier / steady / harder) and a system-prompt
 * directive, keeping the learner near the ~80% success sweet spot. Mastery
 * gains are scaled down as the learner climbs the depth ladder so higher
 * levels must earn promotion with more evidence.
 *
 * Pure functions only — no Pi SDK imports, no clocks — so the quality gates
 * can run against deterministic, testable logic.
 *
 * @packageDocumentation
 */

import { levelRank, pctOf, type DepthLevel } from "./index.js";

/** One graded practice outcome fed to the governor. */
export interface Outcome {
  /** Topic identifier (kebab-case slug). */
  topic: string;
  /** Graded success in [0,1] (1 = fully correct without help). */
  success: number;
  /** ISO-8601 timestamp of when the outcome was recorded. */
  at: string;
}

/** Rosenshine target success rate the governor steers toward. */
export const TARGET_SUCCESS = 0.8;

/** Default number of most-recent outcomes in the rolling window. */
export const GOVERNOR_WINDOW = 8;

/** Minimum outcomes before the rolling success rate is meaningful. */
export const MIN_SAMPLES = 3;

/**
 * Computes the mean success of the most recent outcomes.
 *
 * The window slides over array order (later entries are more recent). With
 * fewer than {@link MIN_SAMPLES} outcomes in the window the signal is noise,
 * so the function returns null.
 *
 * @param opts - The outcome history and an optional window size overriding
 * {@link GOVERNOR_WINDOW}.
 *
 * @returns The mean success in [0,1], or null when under-sampled.
 *
 * @example
 * Three outcomes with success 1, 0.5, and 0 yield a rolling success of `0.5`.
 */
export function rollingSuccess(opts: { outcomes: Outcome[]; window?: number }): number | null {
  const window = opts.window ?? GOVERNOR_WINDOW;
  const recent = opts.outcomes.slice(-window);
  if (recent.length < MIN_SAMPLES) {
    return null;
  }
  const total = recent.reduce((sum, outcome) => sum + outcome.success, 0);
  return total / recent.length;
}

/** Difficulty adjustment direction chosen by the governor. */
export type Dial = "easier" | "steady" | "harder";

/** Rolling success above which the governor raises difficulty. */
const HARDER_ABOVE = 0.9;

/** Rolling success below which the governor lowers difficulty. */
const EASIER_BELOW = 0.7;

/**
 * Chooses the next difficulty dial from the rolling success rate.
 *
 * Above {@link HARDER_ABOVE} the work is too easy; below
 * {@link EASIER_BELOW} it is too hard; a null (under-sampled) rate holds
 * steady.
 *
 * @param opts - The rolling success rate, or null when under-sampled.
 *
 * @returns The {@link Dial} to apply next.
 *
 * @example
 * A rolling success of 0.62 yields the `"easier"` dial.
 */
export function nextDial(opts: { rolling: number | null }): Dial {
  if (opts.rolling === null) {
    return "steady";
  }
  if (opts.rolling > HARDER_ABOVE) {
    return "harder";
  }
  if (opts.rolling < EASIER_BELOW) {
    return "easier";
  }
  return "steady";
}

/** System-prompt directives keyed by dial direction. */
const DIAL_DIRECTIVES: Record<Dial, string> = {
  harder:
    "Success rate is high — raise difficulty: bigger steps, fewer hints " +
    "(max 1 before the learner commits), adversarial edge cases.",
  easier:
    "Success rate is low — shrink the step: smaller task, provide a worked " +
    "partial solution, keep success near 80%.",
  steady: "Challenge is calibrated (~80% success) — hold difficulty steady.",
};

/**
 * Returns the system-prompt directive for a difficulty dial.
 *
 * @param dial - The dial chosen by {@link nextDial}.
 *
 * @returns The directive text to inject into the system prompt.
 *
 * @example
 * dialDirective("steady") returns the hold-difficulty-steady directive.
 */
export function dialDirective(dial: Dial): string {
  return DIAL_DIRECTIVES[dial];
}

/** Mastery gain for a fully successful outcome at the novice level. */
const BASE_GAIN = 0.2;

/** Rungs on the level ladder used to scale gain down toward expert. */
const LEVEL_SPAN = 4;

/** Divisor/multiplier for rounding a gain to two decimal places. */
const HUNDREDTHS = 100;

/**
 * Converts a graded outcome into a mastery gain, scaled by level.
 *
 * The base gain is {@link BASE_GAIN} × success, then scaled by
 * (4 − levelRank) / 4 so novices gain fastest (×1.0) and experts slowest
 * (×0.25), rounded to two decimals.
 *
 * @param opts - The graded success in [0,1] and the learner's level.
 *
 * @returns The mastery gain to record, rounded to two decimals.
 *
 * @example
 * A fully successful outcome at the expert level yields a gain of `0.05`.
 */
export function gainFromOutcome(opts: { success: number; level: DepthLevel }): number {
  const scale = (LEVEL_SPAN - levelRank(opts.level)) / LEVEL_SPAN;
  return Math.round(BASE_GAIN * opts.success * scale * HUNDREDTHS) / HUNDREDTHS;
}

/** Human phrasing for each dial direction in the governor status line. */
const DIAL_PHRASES: Record<Dial, string> = {
  easier: "easing difficulty",
  steady: "holding difficulty steady",
  harder: "raising difficulty",
};

/**
 * Renders the one-line governor status for reports and footers.
 *
 * @param opts - The current dial and the rolling success rate (null renders
 * as "n/a").
 *
 * @returns The status line.
 *
 * @example
 * An easier dial at 0.62 rolling success renders
 * `"governor: target 80% · rolling 62% · easing difficulty"`.
 */
export function governorLine(opts: { dial: Dial; rolling: number | null }): string {
  const rolling = opts.rolling === null ? "n/a" : `${pctOf(opts.rolling)}%`;
  return `governor: target ${pctOf(TARGET_SUCCESS)}% · rolling ${rolling} · ${DIAL_PHRASES[opts.dial]}`;
}
