// Shared plumbing: service-role DB client, auth checks, JSON responses, logging, dates.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export type Db = SupabaseClient;

export const TIMEZONE = "Europe/Belgrade";

/** Service-role client. Credentials come from the Edge runtime's built-in env, never from code. */
export function adminClient(): Db {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!url || !key) throw new Error("Supabase service credentials are not available in this function");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-ingest-secret, x-internal-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export type Caller = "ingest_secret" | "internal" | "user";

/** Constant-time check of x-internal-secret: we compare SHA-256 digests in JS, so the Vault value never
 *  leaves the database and the comparison time doesn't depend on how many characters match. */
async function internalSecretOk(given: string, db: Db): Promise<boolean> {
  const { data, error } = await db.rpc("internal_secret_digest");
  if (error || typeof data !== "string" || data.length !== 64) return false;
  return timingSafeEqual(await sha256Hex(given), data);
}

/** Owner's session only (used by functions that run with verify_jwt = true, i.e. the web app's calls). */
export async function authorizeOwner(req: Request, db: Db): Promise<{ caller: "user"; userId: string } | null> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  // Single-owner system: only the configured owner may use a user session here.
  const { data: isOwner } = await db.rpc("is_brain_owner", { uid: data.user.id });
  return isOwner === true ? { caller: "user", userId: data.user.id } : null;
}

/**
 * Machine-to-machine auth (functions with verify_jwt = false). Accepts, in order:
 *  - x-ingest-secret   == INGEST_SHARED_SECRET (Edge Function secret)   -> webhooks, scripts
 *  - x-internal-secret == Vault 'internal_cron_secret'                   -> pg_cron / pg_net, self-chaining
 *  - (opts.allowUser) the owner's session JWT                            -> the web app's Capture form
 * Both secret comparisons are constant-time.
 */
export async function authorize(
  req: Request,
  db: Db,
  opts: { allowUser?: boolean } = {},
): Promise<{ caller: Caller; userId?: string } | null> {
  const ingestSecret = Deno.env.get("INGEST_SHARED_SECRET");
  const givenIngest = req.headers.get("x-ingest-secret");
  if (ingestSecret && ingestSecret.length >= 16 && givenIngest && timingSafeEqual(givenIngest, ingestSecret)) {
    return { caller: "ingest_secret" };
  }

  const givenInternal = req.headers.get("x-internal-secret");
  if (givenInternal && (await internalSecretOk(givenInternal, db))) return { caller: "internal" };

  if (opts.allowUser) return await authorizeOwner(req, db);
  return null;
}

/** Audit log. `details` must never contain secret values (pattern names + counts only). */
export async function logEvent(
  db: Db,
  level: "info" | "warn" | "error",
  event: string,
  details: Record<string, unknown> = {},
  ref: { source_id?: string | null; origin?: string | null; external_id?: string | null } = {},
): Promise<void> {
  const { error } = await db.from("ingest_log").insert({
    level,
    event,
    details,
    source_id: ref.source_id ?? null,
    origin: ref.origin ?? null,
    external_id: ref.external_id ?? null,
  });
  if (error) console.error(`ingest_log insert failed (${event}):`, error.message);
}

/** YYYY-MM-DD for a moment, in Europe/Belgrade. */
export function localDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(d);
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Normalise before hashing so whitespace-only differences don't defeat dedup. */
export function normaliseForHash(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
