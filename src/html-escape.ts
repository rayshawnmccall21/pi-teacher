/**
 * Injection-safety helpers for building HTML lessons and learning widgets.
 *
 * This is the single source of truth for escaping dynamic values that flow
 * into generated HTML/JS. `escapeHtml` covers text/element context,
 * `escapeAttribute` covers double-quoted attribute context, and `embedJson`
 * produces a payload safe to place inside a `<script type="application/json">`
 * block. Pure functions only — no I/O.
 *
 * @packageDocumentation
 */

/**
 * Escapes a string for safe use in HTML text or element content.
 *
 * Replaces `&`, `<`, `>`, `"`, and `'` with their HTML entities, escaping
 * `&` first so existing entities are not double-encoded.
 *
 * @param value - The raw string to escape.
 *
 * @returns The string with HTML-significant characters replaced by entities.
 *
 * @example
 * `escapeHtml('<b>&"')` returns the entity-encoded `&lt;b&gt;&amp;&quot;`.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Escapes a string for safe use inside a double-quoted HTML attribute.
 *
 * Applies {@link escapeHtml}, then also escapes backticks and newlines so the
 * value cannot terminate the attribute or a template string.
 *
 * @param value - The raw attribute value to escape.
 *
 * @returns The attribute-safe string.
 *
 * @example
 * `escapeAttribute('a\nb')` returns `a&#10;b` with the newline encoded.
 */
export function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/`/g, "&#96;").replace(/\n/g, "&#10;").replace(/\r/g, "&#13;");
}

/**
 * Serialises a value to JSON safe to embed in a `<script>` element.
 *
 * Escapes `<` and the U+2028/U+2029 line separators so the payload cannot
 * close the script tag or break a JavaScript string. `undefined` inputs
 * serialise to the literal `null`.
 *
 * @param value - Any JSON-serialisable value (widget payloads).
 *
 * @returns A JSON string with script-breaking characters escaped.
 *
 * @example
 * `embedJson({ q: 'a<b' })` returns `{"q":"a<b"}` with the `<` escaped.
 */
export function embedJson(value: unknown): string {
  if (value === undefined) {
    return "null";
  }
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
