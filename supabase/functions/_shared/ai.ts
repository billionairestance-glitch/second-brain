// Thin wrapper around the Gemini API (Interactions endpoint, REST) for structured (JSON-schema)
// and free-text calls. GEMINI_API_KEY is an Edge Function secret; GEMINI_MODEL optionally
// overrides the model. Requests are sent with store=false so Google keeps no server-side
// conversation state (the free tier still uses prompts to improve Google's products).

export const AI_MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.8-flash";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
const API_REVISION = "2026-05-20";

export function aiConfigured(): boolean {
  return !!Deno.env.get("GEMINI_API_KEY");
}

/** The model declined (safety block) or produced nothing usable for this one request. */
export class AiRefusal extends Error {}

/** Account-level problem (quota used up, bad/missing key): every further call would fail the same
 *  way, so callers should stop their loops and report once instead of failing note by note. */
export class AiUnavailable extends Error {
  constructor(public reason: "rate_limited" | "auth" | "not_configured", message: string) {
    super(message);
  }
}

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** gemini-3.8-flash supports low / medium / high thinking. */
function thinkingLevel(e: Effort): "low" | "medium" | "high" {
  return e === "low" ? "low" : e === "medium" ? "medium" : "high";
}

type Interaction = {
  status?: string;
  model?: string;
  usage?: unknown;
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
  error?: { code?: string; message?: string };
};

async function create(body: Record<string, unknown>): Promise<Interaction> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new AiUnavailable("not_configured", "GEMINI_API_KEY is not set (add it under Edge Functions -> Secrets)");

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "content-type": "application/json", "Api-Revision": API_REVISION },
    body: JSON.stringify({ model: AI_MODEL, store: false, ...body }),
  });
  const raw = await res.text();
  if (!res.ok) {
    const msg = raw.slice(0, 500);
    if (res.status === 429) {
      throw new AiUnavailable("rate_limited", `Gemini free quota reached (HTTP 429): wait for the limit to reset (daily limits reset at midnight Pacific time). ${msg}`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new AiUnavailable("auth", `Gemini API rejected the key (HTTP ${res.status}): check GEMINI_API_KEY. ${msg}`);
    }
    if (res.status === 400 && /api key not valid|API_KEY_INVALID/i.test(raw)) {
      throw new AiUnavailable("auth", `Gemini API rejected the key: check GEMINI_API_KEY. ${msg}`);
    }
    throw new Error(`Gemini API error (HTTP ${res.status}): ${msg}`);
  }
  return JSON.parse(raw) as Interaction;
}

/** Joins the text of the final model_output step(s). */
function outputText(it: Interaction): string {
  const outs = (it.steps ?? []).filter((s) => s.type === "model_output");
  const last = outs[outs.length - 1];
  return (last?.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
}

function check(it: Interaction, what: string): string {
  if (it.status === "incomplete") throw new Error(`Gemini ${what} was cut off (max_output_tokens)`);
  if (it.status === "failed") throw new AiRefusal(`Gemini could not answer: ${it.error?.message ?? "failed"}`);
  const text = outputText(it);
  if (!text.trim()) throw new AiRefusal("Gemini returned no text (the request may have been blocked by a safety filter)");
  return text;
}

/** One request, JSON-schema constrained output. */
export async function aiJson<T>(opts: {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  effort?: Effort;
  maxTokens?: number;
}): Promise<{ data: T; model: string; usage: unknown }> {
  const it = await create({
    system_instruction: opts.system,
    input: opts.user,
    response_format: { type: "text", mime_type: "application/json", schema: opts.schema },
    generation_config: { max_output_tokens: opts.maxTokens ?? 8000, thinking_level: thinkingLevel(opts.effort ?? "medium") },
  });
  const text = check(it, "response");
  return { data: JSON.parse(text) as T, model: it.model ?? AI_MODEL, usage: it.usage };
}

/** Free-text answer. */
export async function aiText(opts: {
  system: string;
  user: string;
  effort?: Effort;
  maxTokens?: number;
}): Promise<{ text: string; model: string; usage: unknown }> {
  const it = await create({
    system_instruction: opts.system,
    input: opts.user,
    generation_config: { max_output_tokens: opts.maxTokens ?? 16000, thinking_level: thinkingLevel(opts.effort ?? "high") },
  });
  return { text: check(it, "answer"), model: it.model ?? AI_MODEL, usage: it.usage };
}
