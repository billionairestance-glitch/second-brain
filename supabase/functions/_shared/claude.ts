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
  if (!apiKey) throw new ClaudeUnavailable("not_configured", "ANTHROPIC_API_KEY is not set (add it under Edge Functions -> Secrets)");
  client ??= new Anthropic({ apiKey });
  return client;
}

export class ClaudeRefusal extends Error {}

/** Account-level problem (no credits, bad/missing key): every further call would fail the same way,
 *  so callers should stop their loops and report once instead of failing note by note. */
export class ClaudeUnavailable extends Error {
  constructor(public reason: "no_credits" | "auth" | "not_configured", message: string) {
    super(message);
  }
}

async function create(params: Record<string, unknown>) {
  try {
    // deno-lint-ignore no-explicit-any
    return await getClient().beta.messages.create(params as any);
  } catch (e) {
    // deno-lint-ignore no-explicit-any
    const status = (e as any)?.status;
    const msg = e instanceof Error ? e.message : String(e);
    if (status === 400 && /credit balance is too low/i.test(msg)) {
      throw new ClaudeUnavailable(
        "no_credits",
        "Anthropic API credit balance is too low: add credits at console.anthropic.com -> Plans & Billing",
      );
    }
    if (status === 401 || status === 403) {
      throw new ClaudeUnavailable("auth", `Anthropic API rejected the key (HTTP ${status}): check ANTHROPIC_API_KEY`);
    }
    throw e;
  }
}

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
  const res = await create(params);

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
  const res = await create(params);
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
