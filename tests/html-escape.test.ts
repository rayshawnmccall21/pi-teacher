import { describe, expect, it } from "vitest";
import { embedJson, escapeAttribute, escapeHtml } from "../src/html-escape.js";

describe("escapeHtml", () => {
  it("escapes all HTML-significant characters", () => {
    expect(escapeHtml("<b>&\"'")).toBe("&lt;b&gt;&amp;&quot;&#39;");
  });

  it("escapes an ampersand once, not twice", () => {
    expect(escapeHtml("a&b")).toBe("a&amp;b");
  });

  it("neutralises an injection payload", () => {
    expect(escapeHtml("<img src=x onerror=alert(1)>")).not.toContain("<");
  });

  it("returns an empty string unchanged", () => {
    expect(escapeHtml("")).toBe("");
  });
});

describe("escapeAttribute", () => {
  it("escapes a quote and a newline", () => {
    expect(escapeAttribute('a"\nb')).toBe("a&quot;&#10;b");
  });

  it("escapes a backtick", () => {
    expect(escapeAttribute("a`b")).toBe("a&#96;b");
  });
});

describe("embedJson", () => {
  it("escapes a closing script tag", () => {
    const out = embedJson({ q: "</script>" });
    expect(out).toContain("\\u003c/script");
    expect(out).not.toContain("</script>");
  });

  it("round-trips through JSON.parse", () => {
    const value = { a: 1, b: "x<y", list: [true, null] };
    expect(JSON.parse(embedJson(value))).toStrictEqual(value);
  });

  it("escapes the U+2028 line separator", () => {
    const out = embedJson({ q: "a b" });
    expect(out).toContain("\\u2028");
  });

  it("serialises undefined to null", () => {
    expect(embedJson(undefined)).toBe("null");
  });
});
