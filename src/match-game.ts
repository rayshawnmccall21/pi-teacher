/**
 * Term/definition matching widget for discrimination learning.
 *
 * Builds a self-contained, offline, keyboard-accessible HTML fragment where a
 * learner click-selects a term then a definition. Correct pairs lock in;
 * wrong picks flash, deselect, and reveal that pair's "why it belongs". The
 * authoritative mapping ships in an embedded JSON block (never inferable from
 * DOM order — the inline script shuffles both columns), and score plus a
 * localStorage personal best drive self-competition. Pure string builder.
 *
 * @packageDocumentation
 */

import { escapeAttribute, escapeHtml, embedJson } from "./html-escape.js";

/** One term paired with its definition and the reason they belong together. */
export interface MatchPair {
  /** The term or concept shown in the left column. */
  term: string;
  /** The definition that correctly matches the term. */
  definition: string;
  /** Short explanation shown after a wrong pick, of why the pair belongs. */
  why: string;
}

/** Options controlling a rendered match game. */
export interface MatchGameOptions {
  /** Stable id used for element ids and the localStorage best-score key. */
  widgetId: string;
  /** The term/definition pairs the learner must match. */
  pairs: MatchPair[];
  /** Optional guidance encouraging the learner to mix confusable items. */
  interleaveNote?: string;
}

/** Inline stylesheet for the match game; scoped by the `.pt-match` class. */
const MATCH_STYLE = `<style>
.pt-match{font-family:system-ui,sans-serif;max-width:44rem;border:1px solid #cbd;border-radius:8px;padding:1rem}
.pt-match .cols{display:flex;gap:1rem}
.pt-match .col{flex:1;display:flex;flex-direction:column;gap:.5rem}
.pt-match button{padding:.6rem;border:1px solid #99a;border-radius:6px;background:#fff;text-align:left;cursor:pointer;font:inherit}
.pt-match button[aria-selected="true"]{outline:3px solid #2563eb;background:#eff6ff}
.pt-match button.matched{background:#dcfce7;border-color:#16a34a;cursor:default;opacity:.7}
.pt-match button.wrong{animation:pt-shake .3s}
.pt-match .note{font-size:.85rem;color:#475}
.pt-match .why{min-height:1.4rem;color:#b91c1c;font-size:.9rem}
.pt-match .score{font-size:.9rem;font-weight:600}
.pt-match .why-src{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@keyframes pt-shake{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}
</style>`;

/** Inline runtime for the match game; reads the mapping from the JSON block. */
const MATCH_SCRIPT = `<script>
(function(){
  var root=document.currentScript.closest('.pt-match');
  var cfg=JSON.parse(root.querySelector('script[type="application/json"]').textContent);
  var key='pt-match-best:'+cfg.widgetId;
  function shuffle(el){var kids=Array.prototype.slice.call(el.children);for(var i=kids.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1));el.insertBefore(kids[j],kids[i]);var t=kids[i];kids[i]=kids[j];kids[j]=t;}}
  var terms=root.querySelector('[data-col="term"]');
  var defs=root.querySelector('[data-col="def"]');
  var whyBox=root.querySelector('.why');
  var scoreBox=root.querySelector('.score');
  shuffle(terms);shuffle(defs);
  var selTerm=null,score=0,solved=0,total=cfg.answers.length;
  function best(){var v=Number(localStorage.getItem(key)||'0');return isNaN(v)?0:v;}
  function render(msg){scoreBox.textContent='Score '+score+' \\u00b7 Best '+best()+(solved===total?' \\u00b7 Complete!':'');whyBox.textContent=msg||'';}
  function answer(t){for(var i=0;i<cfg.answers.length;i++){if(cfg.answers[i].term===t){return cfg.answers[i];}}return null;}
  function whyOf(t){var el=root.querySelector('.why-src[data-for="'+t+'"]');return el?el.textContent:'';}
  function bind(b){b.addEventListener('click',function(){pick(b);});}
  Array.prototype.forEach.call(root.querySelectorAll('.pt-match button[data-slot]'),bind);
  function pick(b){if(b.classList.contains('matched')){return;}if(b.dataset.kind==='term'){if(selTerm){selTerm.setAttribute('aria-selected','false');}selTerm=b;b.setAttribute('aria-selected','true');return;}if(!selTerm){return;}judge(b);}
  function judge(defBtn){var a=answer(selTerm.dataset.slot);var ok=a&&a.def===defBtn.dataset.slot;if(ok){win(defBtn);}else{score=Math.max(0,score-1);flash(defBtn);selTerm.setAttribute('aria-selected','false');render(whyOf(selTerm.dataset.slot));}selTerm=null;}
  function win(defBtn){score++;solved++;[selTerm,defBtn].forEach(function(e){e.classList.add('matched');e.setAttribute('tabindex','-1');e.setAttribute('aria-selected','false');});if(score>best()){localStorage.setItem(key,String(score));}render('matched');}
  function flash(b){b.classList.add('wrong');setTimeout(function(){b.classList.remove('wrong');},300);}
  render('');
})();
</script>`;

/**
 * Renders the optional interleave note as an escaped paragraph.
 *
 * @param note - The interleave guidance text, or undefined when absent.
 *
 * @returns A `.note` paragraph when a note is given, otherwise an empty string.
 *
 * @example
 * noteHtml("Mix them") returns a `<p class="note">Mix them</p>` fragment.
 */
function noteHtml(note: string | undefined): string {
  if (note === undefined || note.length === 0) {
    return "";
  }
  return `<p class="note">${escapeHtml(note)}</p>`;
}

/**
 * Renders one column of match buttons with escaped text and slot ids.
 *
 * @param items - The escaped-ready label text for each button in the column.
 * @param kind - The column kind, either "term" or "def", tagged on each button.
 *
 * @returns The joined HTML of the column's buttons.
 *
 * @example
 * columnButtons(["T"], "term") returns one `<button data-slot="term0">` element.
 */
function columnButtons(items: string[], kind: string): string {
  return items
    .map((text, i) => {
      const slot = `${kind}${String(i)}`;
      return `<button type="button" data-slot="${slot}" data-kind="${kind}" aria-selected="false">${escapeHtml(text)}</button>`;
    })
    .join("");
}

/** Shape of one entry in the embedded answer-mapping payload. */
interface AnswerEntry {
  /** Slot id of the term button, e.g. `"term0"`. */
  term: string;
  /** Slot id of the correct definition button, e.g. `"def0"`. */
  def: string;
  /** The term label, carried so the mapping is fully described in JSON. */
  termText: string;
  /** The definition label, carried so the mapping is fully described in JSON. */
  defText: string;
}

/**
 * Builds the answer-mapping entries that link term slots to definition slots.
 *
 * Records both the slot linkage and the label text so the authoritative
 * mapping is fully described inside the JSON payload rather than the DOM order.
 *
 * @param pairs - The term/definition pairs whose slot linkage is recorded.
 *
 * @returns One answer entry per pair, keyed by slot ids rather than DOM order.
 *
 * @example
 * For a single term "T" and definition "D", the result is one entry linking
 * slot `"term0"` to slot `"def0"`.
 */
function answerEntries(pairs: MatchPair[]): AnswerEntry[] {
  return pairs.map((p, i) => ({
    term: `term${String(i)}`,
    def: `def${String(i)}`,
    termText: p.term,
    defText: p.definition,
  }));
}

/**
 * Renders the hidden, screen-reader-only "why it belongs" sources per term.
 *
 * @param pairs - The pairs whose reasons are rendered, one span per term slot.
 *
 * @returns The joined HTML of the escaped `.why-src` spans.
 *
 * @example
 * For a single pair whose reason is "W.", the result is one span tagged
 * `data-for="term0"` holding the escaped reason.
 */
function whySources(pairs: MatchPair[]): string {
  return pairs
    .map((p, i) => `<span class="why-src" data-for="term${String(i)}">${escapeHtml(p.why)}</span>`)
    .join("");
}

/**
 * Builds a self-contained term/definition matching game fragment.
 *
 * Emits a `.pt-match` section carrying its own inline style, script, and an
 * embedded JSON payload mapping term slots to definition slots. Buttons render
 * server-side with escaped text but no answer attribute; the runtime shuffles
 * both columns so order never leaks the answer, tracks a running score, and
 * persists a personal best in localStorage keyed by the widget id. The mapping
 * travels only in the JSON block.
 *
 * @param opts - The widget id, pairs to match, and optional interleave note.
 *
 * @returns An HTML fragment string ready to embed in a lesson page.
 *
 * @example
 * For a widget id "m" and one term/definition pair, the result is a
 * `<section class="pt-match">` fragment carrying a JSON payload.
 */
export function buildMatchGame(opts: MatchGameOptions): string {
  const answers = answerEntries(opts.pairs);
  const payload = embedJson({ widgetId: opts.widgetId, answers });
  const wid = escapeAttribute(opts.widgetId);
  return [
    `<section class="pt-match" data-widget="${wid}">`,
    MATCH_STYLE,
    noteHtml(opts.interleaveNote),
    '<div class="cols">',
    `<div class="col" data-col="term" role="list" aria-label="Terms">${columnButtons(
      opts.pairs.map((p) => p.term),
      "term",
    )}</div>`,
    `<div class="col" data-col="def" role="list" aria-label="Definitions">${columnButtons(
      opts.pairs.map((p) => p.definition),
      "def",
    )}</div>`,
    "</div>",
    whySources(opts.pairs),
    '<p class="why" aria-live="assertive"></p>',
    '<p class="score" aria-live="polite" role="status"></p>',
    `<script type="application/json">${payload}</script>`,
    MATCH_SCRIPT,
    "</section>",
  ].join("\n");
}
