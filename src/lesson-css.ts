/**
 * Shared lesson chrome stylesheet for pi-teacher learning artifacts.
 *
 * Returns the full contents of `learning/assets/lesson.css` as a string:
 * design-token custom properties, Tufte-like readable typography, restrained
 * signaling utilities (coherence-first, no decorative flourish), spatial
 * contiguity helpers, a segmented-step helper, a native `<progress>` style,
 * and reduced-motion, dark-scheme, and print media queries. Pure — no I/O.
 *
 * @packageDocumentation
 */

/** Tokens, typography, and signaling/contiguity utilities. */
const BASE_CSS = `:root {
  --fg: #1a1a1a;
  --bg: #fdfdfb;
  --accent: #1d4e89;
  --muted: #5a5a5a;
  --space: 1rem;
  --maxw: 38rem;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  color: var(--fg);
  background: var(--bg);
  font-family: Georgia, "Iowan Old Style", "Palatino Linotype", serif;
  font-size: 1.125rem;
  line-height: 1.6;
  max-width: var(--maxw);
  margin: 0 auto;
  padding: calc(var(--space) * 2) var(--space);
  text-rendering: optimizeLegibility;
}
h1, h2, h3 { line-height: 1.2; font-weight: 600; }
h1 { font-size: 1.9rem; }
h2 { font-size: 1.5rem; margin-top: calc(var(--space) * 2); }
p, li { max-width: var(--maxw); }
a { color: var(--accent); text-underline-offset: 0.15em; }
code, pre {
  font-family: "SF Mono", ui-monospace, Menlo, Consolas, monospace;
  font-size: 0.9em;
}
pre { overflow-x: auto; padding: var(--space); background: rgba(0, 0, 0, 0.04); border-radius: 4px; }
.pt-callout {
  border-left: 3px solid var(--accent);
  padding: calc(var(--space) / 2) var(--space);
  margin: var(--space) 0;
  background: rgba(29, 78, 137, 0.06);
}
.pt-signal { font-weight: 600; color: var(--accent); }
figure { margin: var(--space) 0; }
figure > img, figure > svg, figure > canvas { display: block; max-width: 100%; }
figure > figcaption {
  margin-top: calc(var(--space) / 4);
  font-size: 0.9rem;
  color: var(--muted);
}`;

/** Step sequencing, progress, and responsive-media rules. */
const CHROME_CSS = `.pt-step { margin: var(--space) 0; }
.pt-step[hidden] { display: none; }
.pt-step-nav { display: flex; gap: var(--space); margin-top: var(--space); }
progress {
  width: 100%;
  height: 0.5rem;
  appearance: none;
  border: 0;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.08);
}
progress::-webkit-progress-bar { background: rgba(0, 0, 0, 0.08); border-radius: 999px; }
progress::-webkit-progress-value { background: var(--accent); border-radius: 999px; }
progress::-moz-progress-bar { background: var(--accent); border-radius: 999px; }
button {
  font: inherit;
  color: var(--bg);
  background: var(--accent);
  border: 0;
  border-radius: 4px;
  padding: calc(var(--space) / 2) var(--space);
  cursor: pointer;
  transition: opacity 0.15s ease;
}
button:disabled { opacity: 0.5; cursor: not-allowed; }
input[type="range"] { accent-color: var(--accent); }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; }
}
@media (prefers-color-scheme: dark) {
  :root {
    --fg: #ececec;
    --bg: #16171a;
    --accent: #7fb0e6;
    --muted: #9a9a9a;
  }
  pre { background: rgba(255, 255, 255, 0.06); }
  .pt-callout { background: rgba(127, 176, 230, 0.1); }
}
@media print {
  body { max-width: none; font-size: 11pt; color: #000; background: #fff; }
  button, .pt-step-nav { display: none; }
  a { color: #000; text-decoration: underline; }
  .pt-callout { border-left: 2px solid #000; background: transparent; }
}`;

/**
 * Returns the shared lesson stylesheet as one string.
 *
 * Concatenates the token/typography/signaling base with the step, progress,
 * and media-query chrome. The result is written verbatim to
 * `learning/assets/lesson.css`.
 *
 * @returns The full CSS contents for `learning/assets/lesson.css`.
 *
 * @example
 * `sharedLessonCss()` returns a string containing `:root` and `@media print`.
 */
export function sharedLessonCss(): string {
  return `${BASE_CSS}\n${CHROME_CSS}\n`;
}
