/**
 * Side-channel LLM helper for pi-teacher.
 *
 * Runs a single-shot completion on the session's current model outside the
 * main conversation (recall grading, Pip the protege student, misconception
 * generation). Every failure path degrades to `null` so callers can fall
 * back gracefully.
 */

import { complete } from "@mariozechner/pi-ai";
import type { ExtensionContext } from "@mariozechner/pi-coding-agent";

/**
 * Runs a one-shot side-channel completion and returns the text reply.
 *
 * Returns `null` when no model is configured, auth resolution fails, the
 * request throws, or the reply contains no text.
 */
export async function sideChannel(
  ctx: ExtensionContext,
  systemPrompt: string,
  userText: string,
): Promise<string | null> {
  const model = ctx.model;
  if (model === undefined) {
    return null;
  }
  try {
    const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
    if (!auth.ok) {
      return null;
    }
    const result = await complete(
      model,
      {
        systemPrompt,
        messages: [
          { role: "user", content: [{ type: "text", text: userText }], timestamp: Date.now() },
        ],
      },
      {
        ...(auth.apiKey !== undefined ? { apiKey: auth.apiKey } : {}),
        ...(auth.headers !== undefined ? { headers: auth.headers } : {}),
      },
    );
    const text = result.content
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n")
      .trim();
    return text === "" ? null : text;
  } catch {
    return null;
  }
}
