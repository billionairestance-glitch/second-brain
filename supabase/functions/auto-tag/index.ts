// POST /functions/v1/auto-tag
// Body: { "note_id": "<uuid>" } | { "note_ids": ["<uuid>", ...] } | { "limit": 5 }  (default: next untagged/stale notes)
// Auth: verify_jwt = false; x-ingest-secret or x-internal-secret (constant-time). Called by ingest/nightly-update/scripts.
// Uses Claude (ANTHROPIC_API_KEY secret) for summary, topic tags, client match, action items, decisions.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { tagNote, type TagNoteOutcome } from "../_shared/autotag.ts";
import { ClaudeUnavailable, claudeConfigured } from "../_shared/claude.ts";
import { adminClient, authorize, CORS_HEADERS, errorMessage, json, logEvent, UUID_RE } from "../_shared/core.ts";

const TIME_BUDGET_MS = 110_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json(405, { error: "POST only" });

  const db = adminClient();
  if (!(await authorize(req, db))) return json(401, { error: "unauthorized" });
  if (!claudeConfigured()) return json(503, { error: "ANTHROPIC_API_KEY is not set (Edge Functions -> Secrets)" });

  let body: { note_id?: string; note_ids?: string[]; limit?: number } = {};
  try {
    body = await req.json();
  } catch { /* empty body = default batch */ }

  let ids: string[] = [];
  if (body.note_id) ids = [body.note_id];
  else if (Array.isArray(body.note_ids)) ids = body.note_ids;
  else {
    const limit = Math.min(Math.max(Number(body.limit ?? 5), 1), 25);
    const { data, error } = await db.rpc("notes_needing_work", { work: "tag", max_rows: limit });
    if (error) return json(500, { error: error.message });
    ids = (data ?? []).map((r: { note_id: string }) => r.note_id);
  }
  if (ids.some((id) => !UUID_RE.test(id))) return json(400, { error: "note ids must be UUIDs" });

  const deadline = Date.now() + TIME_BUDGET_MS;
  const tagged: TagNoteOutcome[] = [];
  const failed: { note_id: string; error: string }[] = [];
  const skipped: string[] = [];
  let unavailable: ClaudeUnavailable | null = null;

  for (const id of ids) {
    if (unavailable || Date.now() > deadline - 30_000) {
      skipped.push(id);
      continue;
    }
    try {
      tagged.push(await tagNote(db, id));
    } catch (e) {
      const error = errorMessage(e);
      failed.push({ note_id: id, error });
      if (e instanceof ClaudeUnavailable) unavailable = e; // same for every note: stop calling Claude
      await logEvent(db, "error", "autotag_failed", { note_id: id, error, ...(unavailable ? { reason: unavailable.reason } : {}) });
    }
  }
  if (tagged.length) await logEvent(db, "info", "autotag_run", { tagged: tagged.length, failed: failed.length });
  if (unavailable && !tagged.length) {
    return json(503, { error: unavailable.message, reason: unavailable.reason, tagged, failed, skipped });
  }
  return json(200, { tagged, failed, skipped_for_time: skipped });
});
