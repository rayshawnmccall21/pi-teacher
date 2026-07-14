/**
 * Slider-driven live-visualization scaffold for guided exploration lessons.
 *
 * Emits a self-contained `<section class="pt-sim">` fragment: one native range
 * input per declared parameter (each paired with an `<output>`), a canvas
 * redrawn from a whitelisted compute expression, a predict-then-test prompt
 * shown before the sliders unlock, and a text summary mirroring the canvas for
 * screen readers. Scaffolded exploration, not free play. Dynamic values are
 * escaped via `./html-escape.js`; the compute expression is validated before
 * being embedded. Pure functions only — no I/O.
 *
 * @packageDocumentation
 */

import { escapeAttribute, escapeHtml, embedJson } from "./html-escape.js";

/** One tunable parameter driving the visualization. */
export interface SimParam {
  /** JS identifier bound in the compute expression, e.g. "a". */
  name: string;
  /** Human-readable label shown next to the slider. */
  label: string;
  /** Minimum slider value. */
  min: number;
  /** Maximum slider value. */
  max: number;
  /** Step increment for keyboard and pointer operation. */
  step: number;
  /** Initial slider value. */
  value: number;
}

/** Options controlling {@link buildSim}. */
export interface SimTemplateOptions {
  /** Stable id used to namespace element ids and the JSON data block. */
  widgetId: string;
  /** The parameters exposed as sliders, in display order. */
  params: SimParam[];
  /** Predict-then-test prompt shown before the sliders are enabled. */
  predictPrompt: string;
  /** Whitelisted expression of the declared params and `x`, e.g. "a*Math.sin(b*x)". */
  computeExpr: string;
  /** Optional id of an inline `<svg>` template to drive instead of the canvas. */
  svgTemplateId?: string;
}

/** Characters permitted in a compute expression (plus `Math.` usages). */
const SAFE_EXPR_PATTERN = /^[0-9a-zA-Z_+\-*/(). ,]*$/;

/** Identifiers that must never appear in a compute expression. */
const FORBIDDEN_IDENTIFIERS = /\b(?:window|document|fetch|globalThis|constructor|import|require)\b/;

/** Characters that would let an expression escape its evaluation sandbox. */
const FORBIDDEN_CHARS = /[=;[\]`]/;

/**
 * Validates a compute expression against the injection whitelist.
 *
 * Permits only digits, latin letters, underscore, arithmetic, parentheses,
 * dot, space, and comma (covering `Math.` usages), and rejects any assignment,
 * statement separator, bracket access, backtick, or dangerous global
 * identifier. Kept module-private and exercised through {@link buildSim}.
 *
 * @param expr - The raw compute expression to check.
 *
 * @returns `true` when the expression is safe to embed and evaluate.
 *
 * @example
 * `isSafeExpr("a*Math.sin(b*x)")` returns `true`; `isSafeExpr("x=1")` is `false`.
 */
function isSafeExpr(expr: string): boolean {
  if (FORBIDDEN_CHARS.test(expr)) {
    return false;
  }
  if (!SAFE_EXPR_PATTERN.test(expr)) {
    return false;
  }
  return !FORBIDDEN_IDENTIFIERS.test(expr);
}

/**
 * Renders one slider row: a range input paired with a live-value output.
 *
 * The slider starts disabled so exploration is gated behind the prediction
 * step, and is keyboard-operable once enabled.
 *
 * @param param - The parameter to render a control for.
 * @param widgetId - The already-attribute-safe widget id namespace.
 *
 * @returns The HTML for one labelled, disabled slider row.
 *
 * @example
 * A param named "a" yields an `<input type="range" id="w-a" ...>` row.
 */
function renderSlider(param: SimParam, widgetId: string): string {
  const id = `${widgetId}-${escapeAttribute(param.name)}`;
  const label = escapeHtml(param.label);
  return (
    `<div class="pt-sim-row">` +
    `<label for="${id}">${label}</label>` +
    `<input type="range" id="${id}" class="pt-sim-slider" data-name="${escapeAttribute(param.name)}" ` +
    `min="${String(param.min)}" max="${String(param.max)}" step="${String(param.step)}" ` +
    `value="${String(param.value)}" disabled aria-disabled="true" />` +
    `<output for="${id}" aria-live="polite">${String(param.value)}</output>` +
    `</div>`
  );
}

/**
 * Builds a self-contained slider-driven simulation fragment.
 *
 * Emits a predict-then-test prompt, then a disabled slider per parameter (each
 * paired with a polite `<output>`), a `<canvas>` redrawn from `computeExpr` on
 * input, and a `pt-sim-summary` text mirror for screen readers. Params and the
 * validated expression ship via a JSON data block; the inline script evaluates
 * the expression over the declared params and `x` only.
 *
 * @param opts - The widget id, params, predict prompt, and compute expression.
 *
 * @returns A `<section class="pt-sim">` HTML fragment.
 *
 * @throws Error When `computeExpr` fails the injection whitelist.
 *
 * @example
 * `buildSim({ widgetId: "s", params, predictPrompt: "Guess.", computeExpr: "a*x" })`
 * returns a slider fragment; passing `computeExpr: "fetch(1)"` throws.
 */
export function buildSim(opts: SimTemplateOptions): string {
  if (!isSafeExpr(opts.computeExpr)) {
    throw new Error(`Unsafe computeExpr rejected by whitelist: ${opts.computeExpr}`);
  }
  const wid = escapeAttribute(opts.widgetId);
  const prompt = escapeHtml(opts.predictPrompt);
  const sliders = opts.params.map((param) => renderSlider(param, wid)).join("");
  const data = embedJson({
    params: opts.params,
    expr: opts.computeExpr,
    svgTemplateId: opts.svgTemplateId ?? null,
  });
  return (
    `<section class="pt-sim" data-widget-id="${wid}">` +
    `<style>@media (prefers-reduced-motion: reduce){.pt-sim *{transition:none!important}}</style>` +
    `<p class="pt-sim-predict">${prompt}</p>` +
    `<button type="button" class="pt-sim-start" data-target="${wid}">I have a prediction — explore</button>` +
    `<div class="pt-sim-controls">${sliders}</div>` +
    `<canvas class="pt-sim-canvas" id="${wid}-canvas" role="img" aria-label="Simulation output"></canvas>` +
    `<p class="pt-sim-summary" aria-live="polite" data-role="a11y-mirror"></p>` +
    `<script type="application/json" id="${wid}-data">${data}</script>` +
    renderScript(wid) +
    `</section>`
  );
}

/**
 * Renders the learner-controlled redraw script for one simulation.
 *
 * Reads the JSON data block, evaluates the validated expression over the
 * declared params and `x`, and redraws the canvas plus text summary on every
 * slider input. No auto-loop: updates are driven only by learner interaction.
 *
 * @param wid - The attribute-safe widget id namespace.
 *
 * @returns The inline `<script>` element as a string.
 *
 * @example
 * `renderScript("s")` returns a `<script>` reading `#s-data` and drawing `#s-canvas`.
 */
function renderScript(wid: string): string {
  const idJson = embedJson(wid);
  return (
    `<script>(function(){` +
    `var wid=${idJson};` +
    `var root=document.querySelector('[data-widget-id="'+wid+'"]');` +
    `if(!root){return;}` +
    `var cfg=JSON.parse(document.getElementById(wid+'-data').textContent);` +
    `var names=cfg.params.map(function(p){return p.name;});` +
    `var fn=new Function(names.concat('x').join(','),'return ('+cfg.expr+')');` +
    `var canvas=root.querySelector('.pt-sim-canvas');` +
    `var summary=root.querySelector('.pt-sim-summary');` +
    `var sliders=Array.prototype.slice.call(root.querySelectorAll('.pt-sim-slider'));` +
    `function draw(){` +
    `var args=sliders.map(function(s){return Number(s.value);});` +
    `var ctx=canvas.getContext('2d');var w=canvas.width=canvas.clientWidth||300;var h=canvas.height=150;` +
    `ctx.clearRect(0,0,w,h);ctx.beginPath();` +
    `var min=Infinity,max=-Infinity,i;` +
    `for(i=0;i<w;i++){var y=fn.apply(null,args.concat(i/20));if(y<min){min=y;}if(y>max){max=y;}}` +
    `var span=(max-min)||1;` +
    `for(i=0;i<w;i++){var v=fn.apply(null,args.concat(i/20));var py=h-((v-min)/span)*h;` +
    `if(i===0){ctx.moveTo(i,py);}else{ctx.lineTo(i,py);}}` +
    `ctx.stroke();` +
    `summary.textContent='Curve of '+cfg.expr+' ranging from '+min.toFixed(2)+' to '+max.toFixed(2)+'.';` +
    `}` +
    `sliders.forEach(function(s){s.addEventListener('input',function(){` +
    `var out=root.querySelector('output[for="'+s.id+'"]');if(out){out.textContent=s.value;}draw();});});` +
    `var start=root.querySelector('.pt-sim-start');` +
    `start.addEventListener('click',function(){` +
    `sliders.forEach(function(s){s.disabled=false;s.setAttribute('aria-disabled','false');});` +
    `start.disabled=true;draw();});` +
    `})();</script>`
  );
}
