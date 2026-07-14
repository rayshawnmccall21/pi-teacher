/**
 * Flip-card flashcard widget for active recall.
 *
 * Builds a self-contained, offline, keyboard-accessible HTML fragment where
 * each card is a native `<button>` (Enter/Space flips it) showing its front
 * first and revealing the back only on flip, forcing a retrieval attempt.
 * Prev/next navigation walks the deck and an aria-live region announces the
 * revealed face. The 3D transform is gated behind a
 * `prefers-reduced-motion: no-preference` media query with an instant
 * show/hide fallback. Card data ships via an embedded JSON block. Pure string
 * builder.
 *
 * @packageDocumentation
 */

import { escapeAttribute, escapeHtml, embedJson } from "./html-escape.js";

/** One flashcard with a prompt front and an answer back. */
export interface Flashcard {
  /** The prompt shown before flipping; the retrieval cue. */
  front: string;
  /** The answer revealed after flipping. */
  back: string;
}

/** Options controlling a rendered flashcard deck. */
export interface FlashcardOptions {
  /** Stable id used for element ids within the fragment. */
  widgetId: string;
  /** The cards making up the deck. */
  cards: Flashcard[];
}

/** Inline stylesheet for the flashcard deck; scoped by `.pt-flash`. */
const FLASH_STYLE = `<style>
.pt-flash{font-family:system-ui,sans-serif;max-width:32rem;border:1px solid #cbd;border-radius:8px;padding:1rem;text-align:center}
.pt-flash .pt-card{width:100%;min-height:8rem;border:1px solid #99a;border-radius:8px;background:#fff;font:inherit;font-size:1.1rem;padding:1.5rem;cursor:pointer}
.pt-flash .pt-card .back{display:none}
.pt-flash .pt-card.is-flipped .front{display:none}
.pt-flash .pt-card.is-flipped .back{display:block}
.pt-flash .nav{display:flex;justify-content:space-between;align-items:center;margin-top:.75rem}
.pt-flash .nav button{font:inherit;padding:.4rem .8rem;border:1px solid #99a;border-radius:6px;background:#fff;cursor:pointer}
.pt-flash .pos{font-size:.9rem;color:#475}
@media (prefers-reduced-motion: no-preference){
.pt-flash .pt-card{transform-style:preserve-3d;transition:transform .4s}
.pt-flash .pt-card.is-flipped{transform:rotateX(4deg)}
}
</style>`;

/** Inline runtime for the flashcard deck; reads config from the JSON block. */
const FLASH_SCRIPT = `<script>
(function(){
  var root=document.currentScript.closest('.pt-flash');
  var cfg=JSON.parse(root.querySelector('script[type="application/json"]').textContent);
  var card=root.querySelector('.pt-card');
  var frontEl=card.querySelector('.front');
  var backEl=card.querySelector('.back');
  var posEl=root.querySelector('.pos');
  var live=root.querySelector('.pt-live');
  var i=0;
  function show(){var c=cfg.cards[i];card.classList.remove('is-flipped');frontEl.textContent=c.front;backEl.textContent=c.back;posEl.textContent=(i+1)+' / '+cfg.cards.length;live.textContent='Card '+(i+1)+', front: '+c.front;}
  function flip(){card.classList.toggle('is-flipped');var f=card.classList.contains('is-flipped');live.textContent=(f?'Back: '+cfg.cards[i].back:'Front: '+cfg.cards[i].front);}
  function go(d){i=(i+d+cfg.cards.length)%cfg.cards.length;show();}
  card.addEventListener('click',flip);
  root.querySelector('[data-nav="prev"]').addEventListener('click',function(){go(-1);});
  root.querySelector('[data-nav="next"]').addEventListener('click',function(){go(1);});
  show();
})();
</script>`;

/** Index of the card shown first when the deck loads. */
const FIRST_CARD = 0;

/**
 * Renders the first card's faces with escaped text for the initial paint.
 *
 * @param cards - The deck; the first card seeds the visible front and back.
 *
 * @returns The `.front` and `.back` span markup with escaped text.
 *
 * @example
 * For a first card with front "Q" and back "A", the result is spans holding
 * `Q` and `A`.
 */
function initialFaces(cards: Flashcard[]): string {
  const first = cards[FIRST_CARD];
  const front = first === undefined ? "" : escapeHtml(first.front);
  const back = first === undefined ? "" : escapeHtml(first.back);
  return `<span class="front">${front}</span><span class="back">${back}</span>`;
}

/**
 * Builds a self-contained flashcard deck fragment for active recall.
 *
 * Emits a `.pt-flash` section carrying its own inline style, script, and an
 * embedded JSON payload of the cards. Each card is a native `<button>` so
 * Enter/Space flips it; the front shows first and the back reveals only on
 * flip. The first card's faces render escaped server-side, and prev/next
 * navigation swaps in later cards via the payload while an aria-live region
 * announces the visible face. The 3D transform is gated behind a
 * reduced-motion media query. Card text is always escaped, never raw HTML.
 *
 * @param opts - The widget id and the cards making up the deck.
 *
 * @returns An HTML fragment string ready to embed in a lesson page.
 *
 * @example
 * For a widget id "d" and one card, the result is a
 * `<section class="pt-flash">` fragment carrying a JSON payload.
 */
export function buildFlashcards(opts: FlashcardOptions): string {
  const payload = embedJson({ widgetId: opts.widgetId, cards: opts.cards });
  const wid = escapeAttribute(opts.widgetId);
  const pos = `${String(FIRST_CARD + 1)} / ${String(opts.cards.length)}`;
  return [
    `<section class="pt-flash" data-widget="${wid}">`,
    FLASH_STYLE,
    '<button type="button" class="pt-card" aria-label="Flashcard; press Enter to flip">',
    initialFaces(opts.cards),
    "</button>",
    '<div class="nav">',
    '<button type="button" data-nav="prev">Prev</button>',
    `<span class="pos">${escapeHtml(pos)}</span>`,
    '<button type="button" data-nav="next">Next</button>',
    "</div>",
    '<p class="pt-live" aria-live="polite" role="status"></p>',
    `<script type="application/json">${payload}</script>`,
    FLASH_SCRIPT,
    "</section>",
  ].join("\n");
}
