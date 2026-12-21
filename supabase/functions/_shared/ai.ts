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

/** Account-level problem (quota used up, bad/missing key, Gemini overloaded after retries): every further
 *  call would fail the same way, so callers should stop their loops and report once instead of failing note by note. */
export class AiUnavailable extends Error {
  constructor(public reason: "rate_limited" | "auth" | "not_configured" | "busy", message: string) {
    super(message);
  }
}

// Temporary server-side errors (e.g. 503 "high demand" on the free tier) are retried with backoff:
// waits of ~1s, 2s, 4s (plus jitter, or the server's Retry-After, capped at 8s) = 4 attempts in all.
const RETRY_STATUSES = new Set([500, 502, 503, 504]);
const MAX_ATTEMPTS = 4;
const RETRY_BASE_MS = Number(Deno.env.get("GEMINI_RETRY_BASE_MS") ?? 1000);
const RETRY_CAP_MS = 8000;

function retryDelay(attempt: number, retryAfter: string | null): number {
  const s = retryAfter ? Number(retryAfter) : NaN;
  if (Number.isFinite(s) && s >= 0) return Math.min(s * 1000, RETRY_CAP_MS);
  const base = RETRY_BASE_MS * 2 ** (attempt - 1);
  return Math.min(base + Math.random() * base * 0.25, RETRY_CAP_MS);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Used only when AI_MODEL is still overloaded (503) after its retries. Set GEMINI_FALLBACK_MODEL="" to disable.
const FALLBACK_MODEL = Deno.env.get("GEMINI_FALLBACK_MODEL") ?? "gemini-3.5-flash-lite";
const FALLBACK_ATTEMPTS = 2;

// Each request is cut off after REQUEST_TIMEOUT_MS, and one AI call (all retries + fallback) gets at most
// CALL_BUDGET_MS, so a hanging Gemini can't run a function into Supabase's 150 s wall-clock limit.
const REQUEST_TIMEOUT_MS = Number(Deno.env.get("GEMINI_REQUEST_TIMEOUT_MS") ?? 40_000);
const CALL_BUDGET_MS = Number(Deno.env.get("GEMINI_CALL_BUDGET_MS") ?? 60_000);

class Timeout extends Error {}

/** POSTs one interaction, retrying temporary errors (RETRY_STATUSES, network failures, timeouts) with backoff,
 *  never past `deadline` (epoch ms). */
async function send(
  apiKey: string,
  body: Record<string, unknown>,
  attempts: number,
  deadline: number,
): Promise<{ res: Response; raw: string }> {
  const payload = JSON.stringify(body);
  for (let attempt = 1; ; attempt++) {
    const left = deadline - Date.now();
    if (left < 2000) throw new Timeout(`no time left for another Gemini attempt (${body.model})`);
    let res: Response;
    let raw: string;
    try {
      res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "x-goog-api-key": apiKey, "content-type": "application/json", "Api-Revision": API_REVISION },
        body: payload,
        signal: AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, left)),
      });
      raw = await res.text();
    } catch (e) {
      // Network failure or timeout: retry like a 503 while attempts and time remain.
      const timedOut = e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError");
      if (attempt >= attempts) throw timedOut ? new Timeout(`Gemini (${body.model}) did not answer in time`) : e;
      await sleep(retryDelay(attempt, null));
      continue;
    }
    if (!RETRY_STATUSES.has(res.status) || attempt >= attempts) return { res, raw };
    const wait = retryDelay(attempt, res.headers.get("retry-after"));
    if (Date.now() + wait + 2000 > deadline) return { res, raw };
    await sleep(wait);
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

  const deadline = Date.now() + CALL_BUDGET_MS;
  const busy = (detail: string) =>
    new AiUnavailable("busy", `Gemini is busy right now (${detail}): try again in a few minutes.`);
  const fallbackOn = !!FALLBACK_MODEL && FALLBACK_MODEL !== AI_MODEL;
  // thinking_level is dropped for the fallback because not every model accepts the same levels.
  const { thinking_level: _drop, ...lightGen } = (body.generation_config ?? {}) as Record<string, unknown>;
  const fallback = () =>
    send(apiKey, { ...body, model: FALLBACK_MODEL, store: false, generation_config: lightGen }, FALLBACK_ATTEMPTS, deadline);

  let res: Response;
  let raw: string;
  try {
    ({ res, raw } = await send(apiKey, { model: AI_MODEL, store: false, ...body }, MAX_ATTEMPTS, deadline));
  } catch (e) {
    if (!(e instanceof Timeout)) throw e;
    if (!fallbackOn) throw busy(`${AI_MODEL} timed out`);
    try {
      ({ res, raw } = await fallback());
    } catch (e2) {
      if (e2 instanceof Timeout) throw busy(`${AI_MODEL} and ${FALLBACK_MODEL} timed out`);
      throw e2;
    }
  }
  // Primary model still overloaded: try the lighter free fallback model.
  if (res.status === 503 && fallbackOn) {
    try {
      ({ res, raw } = await fallback());
    } catch (e) {
      if (e instanceof Timeout) throw busy(`HTTP 503 from ${AI_MODEL}, then ${FALLBACK_MODEL} timed out`);
      throw e;
    }
  }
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
    if (res.status === 503) {
      throw new AiUnavailable("busy", `Gemini is busy right now (HTTP 503 after retries${FALLBACK_MODEL && FALLBACK_MODEL !== AI_MODEL ? ` and fallback ${FALLBACK_MODEL}` : ""}): try again in a few minutes. ${msg}`);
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
