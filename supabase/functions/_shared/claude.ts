// Thin wrapper around the Anthropic SDK for structured (JSON-schema) calls.
// ANTHROPIC_API_KEY is an Edge Function secret; CLAUDE_MODEL optionally overrides the model.
import Anthropic from "npm:@anthropic-ai/sdk";

export const CLAUDE_MODEL = Deno.env.get("CLAUDE_MODEL") ?? "claude-opus-5-5";

let client: Anthropic | null = null;

export function claudeConfigured(): boolean {
  return !!Deno.env.get("ANTHROPIC_API_KEY");
}

function getClient(): Anthropic {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set (add it under Edge Functions -> Secrets)");
  client ??= new Anthropic({ apiKey });
  return client;
}

export class ClaudeRefusal extends Error {}

/**
 * One request, JSON-schema constrained output. Uses the server-side refusal fallback
 * ("default" routing) so a safety-classifier decline is retried on a suitable model
 * instead of failing the pipeline.
 */
export async function claudeJson<T>(opts: {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  maxTokens?: number;
}): Promise<{ data: T; model: string; usage: unknown }> {
  const params = {
    model: CLAUDE_MODEL,
    max_tokens: opts.maxTokens ?? 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: opts.system,
    output_config: {
      effort: opts.effort ?? "medium",
      format: { type: "json_schema", schema: opts.schema },
    },
    messages: [{ role: "user", content: opts.user }],
  };
  // deno-lint-ignore no-explicit-any
  const res = await getClient().beta.messages.create(params as any);

  if (res.stop_reason === "refusal") {
    // deno-lint-ignore no-explicit-any
    const cat = (res as any).stop_details?.category ?? "unspecified";
    throw new ClaudeRefusal(`Claude declined this request (category: ${cat})`);
  }
  if (res.stop_reason === "max_tokens") throw new Error("Claude response was cut off (max_tokens)");

  const text = res.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  return { data: JSON.parse(text) as T, model: res.model, usage: res.usage };
}

/** Free-text answer (used by `ask`). */
export async function claudeText(opts: {
  system: string;
  user: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  maxTokens?: number;
}): Promise<{ text: string; model: string; usage: unknown }> {
  const params = {
    model: CLAUDE_MODEL,
    max_tokens: opts.maxTokens ?? 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: opts.system,
    output_config: { effort: opts.effort ?? "high" },
    messages: [{ role: "user", content: opts.user }],
  };
  // deno-lint-ignore no-explicit-any
  const res = await getClient().beta.messages.create(params as any);
  if (res.stop_reason === "refusal") {
    // deno-lint-ignore no-explicit-any
    const cat = (res as any).stop_details?.category ?? "unspecified";
    throw new ClaudeRefusal(`Claude declined this request (category: ${cat})`);
  }
  const text = res.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  return { text, model: res.model, usage: res.usage };
}
