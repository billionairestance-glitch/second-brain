// POST /functions/v1/ingest[?adapter=generic|fathom|notion][&defer_tagging=true]
// Header: x-ingest-secret: <INGEST_SHARED_SECRET>   (or a signed-in user's JWT for the generic adapter)
// Body (generic): { type, origin?, external_id?, title?, content, url?, client?, occurred_at?, library? }
//
// Pipeline: auth -> validate -> SECRET SCAN + REDACT -> dedup -> source -> note -> (call/framework/offer row)
//           -> system tags (source + date) -> chunks -> embed-worker (gte-small, batched) + auto-tag in background.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { AdapterNotConfigured, ADAPTERS, type IngestPayload, SOURCE_TYPES } from "../_shared/adapters.ts";
import { tagNote } from "../_shared/autotag.ts";
import { fallbackSummary, type LibraryFields, type LibraryKind, needsLibrarySummary } from "../_shared/summary.ts";
import { ClaudeUnavailable, claudeConfigured } from "../_shared/claude.ts";
import { writeLibrarySummary } from "../_shared/library_ai.ts";
import {
  adminClient,
  authorize,
  CORS_HEADERS,
  type Db,
  errorMessage,
  json,
  localDate,
  logEvent,
  normaliseForHash,
  sha256Hex,
  UUID_RE,
} from "../_shared/core.ts";
import { rebuildNoteChunks, requestEmbeddingRun } from "../_shared/embeddings.ts";
import { verifyFathomSignature } from "../_shared/fathom.ts";
import { scanAndRedact, scanFields } from "../_shared/secret-scanner.ts";
import { applySystemTags } from "../_shared/tags.ts";

const MAX_CONTENT_CHARS = 1_500_000;

function validate(p: IngestPayload): string | null {
  if (!p || typeof p !== "object") return "body must be a JSON object";
  if (!SOURCE_TYPES.includes(p.type)) return `type must be one of: ${SOURCE_TYPES.join(", ")}`;
  if (typeof p.content !== "string" || !p.content.trim()) return "content is required";
  if (p.content.length > MAX_CONTENT_CHARS) return `content too large (max ${MAX_CONTENT_CHARS} chars)`;
  if (p.occurred_at && Number.isNaN(Date.parse(p.occurred_at))) return "occurred_at must be an ISO date/time";
  if (p.url && !/^https?:\/\//i.test(p.url)) return "url must start with http(s)://";
  if (p.origin && !/^[a-z0-9_.-]{1,40}$/i.test(p.origin)) return "origin must be a short identifier";
  return null;
}

function deriveTitle(content: string, type: string): string {
  const first = content.split("\n").map((l) => l.trim()).find((l) => l.length > 0) ?? type;
  return first.replace(/^#+\s*/, "").slice(0, 120);
}

async function resolveClient(db: Db, client: IngestPayload["client"]): Promise<{ id: string | null; created: boolean }> {
  if (!client) return { id: null, created: false };
  if (typeof client === "string" && UUID_RE.test(client)) {
    const { data } = await db.from("clients").select("id").eq("id", client).maybeSingle();
    return { id: data?.id ?? null, created: false };
  }
  const name = (typeof client === "string" ? client : client.name ?? "").trim();
  const company = typeof client === "object" ? client.company ?? null : null;
  if (!name) return { id: null, created: false };
  const { data: all, error } = await db.from("clients").select("id, name, company").limit(1000);
  if (error) throw error;
  const n = name.toLowerCase();
  const hit = (all ?? []).find((c) => c.name.toLowerCase() === n || (c.company ?? "").toLowerCase() === n);
  if (hit) return { id: hit.id, created: false };
  const { data: created, error: e2 } = await db
    .from("clients")
    .insert({ name: name.slice(0, 200), company, status: "lead", notes: "Auto-created by ingest; review me." })
    .select("id")
    .single();
  if (e2) throw e2;
  return { id: created.id, created: true };
}

/** Frameworks / offers also get a row in their own table, linked to the searchable note.
 *  Structured fields come from payload.library (secret-scanned here); otherwise they're derived from the note. */
async function upsertLibraryRow(
  db: Db,
  type: string,
  noteId: string,
  title: string,
  content: string,
  library: IngestPayload["library"],
) {
  const table = type === "framework" ? "frameworks" : type === "offer" ? "offers" : null;
  if (!table) return;
  const clean = (v: unknown, max = 5000) =>
    typeof v === "string" && v.trim() ? scanAndRedact(v).text.trim().slice(0, max) : null;
  const lib = library ?? {};
  const name = clean(lib.name, 300) ?? title;
  const { data } = await db.from(table)
    .select(table === "frameworks" ? "id, description, use_when, ai_summary" : "id, description, ideal_client, ai_summary")
    .eq("note_id", noteId).maybeSingle();
  const row: Record<string, unknown> = table === "frameworks"
    ? {
      name,
      description: clean(lib.description) ?? content.slice(0, 500),
      use_when: clean(lib.use_when),
      body: clean(lib.body, 200_000) ?? content,
      note_id: noteId,
    }
    : {
      name,
      description: clean(lib.description) ?? content,
      price_range: clean(lib.price_range, 300),
      ideal_client: clean(lib.ideal_client),
      deliverables: (Array.isArray(lib.deliverables) ? lib.deliverables : [])
        .map((d) => clean(d, 500)).filter((d): d is string => !!d),
      note_id: noteId,
    };
  const kind = type as LibraryKind;
  // deno-lint-ignore no-explicit-any
  const prev = (data ?? null) as any;
  const needs = needsLibrarySummary(kind, prev, row as LibraryFields);
  // Source text changed: drop the stale summary now; a new one is written below (or nightly, if Claude is down).
  if (needs && prev?.ai_summary) Object.assign(row, { ai_summary: null, ai_summary_at: null });
  const res = data
    ? await db.from(table).update(row).eq("id", prev.id).select("id").single()
    : await db.from(table).insert(row).select("id").single();
  if (res.error) throw res.error;
  if (!needs) return;
  try {
    await writeLibrarySummary(db, kind, res.data.id, row);
  } catch (e) {
    if (e instanceof ClaudeUnavailable) {
      await logEvent(db, "info", "ai_summary_skipped", { table, reason: e.reason });
    } else {
      await logEvent(db, "warn", "ai_summary_failed", { table, error: errorMessage(e).slice(0, 300) });
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json(405, { error: "POST only" });

  const db = adminClient();
  const params = new URL(req.url).searchParams;
  const adapterName = params.get("adapter") ?? "generic";
  const adapter = ADAPTERS[adapterName];
  if (!adapter) return json(400, { error: `unknown adapter '${adapterName}'`, adapters: Object.keys(ADAPTERS) });

  // Auth: our own secrets work everywhere; the Fathom route also accepts a valid Fathom signature
  // (Fathom can't send custom headers). The signature covers the RAW body, so read it as text first.
  const rawBody = await req.text();
  // A signed-in user (the web app's capture form) may ingest too; rows get the owner via RLS-safe trigger.
  let caller: string | null = (await authorize(req, db, { allowUser: adapterName === "generic" }))?.caller ?? null;
  if (!caller && adapterName === "fathom") {
    const fathomSecret = Deno.env.get("FATHOM_WEBHOOK_SECRET");
    if (!fathomSecret) return json(500, { error: "FATHOM_WEBHOOK_SECRET is not set (Edge Functions -> Secrets)" });
    if (await verifyFathomSignature(fathomSecret, req.headers, rawBody)) {
      caller = "fathom_signature";
    } else {
      await logEvent(db, "warn", "webhook_signature_invalid", { adapter: "fathom" }, { origin: "fathom" });
      return json(401, { error: "invalid Fathom webhook signature" });
    }
  }
  if (!caller) return json(401, { error: "unauthorized: send x-ingest-secret" });

  let payload: IngestPayload;
  try {
    payload = adapter(JSON.parse(rawBody));
  } catch (e) {
    if (e instanceof AdapterNotConfigured) return json(501, { error: e.message });
    return json(400, { error: `invalid JSON body: ${errorMessage(e)}` });
  }
  const invalid = validate(payload);
  if (invalid) return json(400, { error: invalid });

  const origin = (payload.origin ?? (adapterName === "generic" ? "webhook" : adapterName)).toLowerCase();
  const externalId = payload.external_id ? String(payload.external_id).slice(0, 300) : null;

  // Notes are personal: skip recorded meetings you weren't in (e.g. a teammate's Fathom recording).
  if (adapterName === "fathom" && payload.call_meta?.attendees?.length) {
    const { data: mine, error: aErr } = await db.rpc("is_owner_attendee", { p_attendees: payload.call_meta.attendees });
    if (!aErr && mine === false) {
      await logEvent(db, "info", "skipped_not_attendee", { adapter: adapterName, attendees: payload.call_meta.attendees.length }, {
        origin,
        external_id: externalId,
      });
      return json(200, { status: "skipped", reason: "not_attendee" });
    }
  }

  try {
    // 1) SECRET SCAN: nothing below this line ever sees the raw text.
    const scan = scanFields({
      title: payload.title ?? deriveTitle(payload.content, payload.type),
      content: payload.content,
      url: payload.url ?? null,
    });
    const title = (scan.fields.title ?? "").trim().slice(0, 300) || payload.type;
    const content = (scan.fields.content ?? "").trim();
    const url = scan.fields.url ?? null;

    const contentHash = await sha256Hex(normaliseForHash(`${title}\n${content}`));
    const occurredAt = payload.occurred_at ? new Date(payload.occurred_at).toISOString() : null;
    const noteDate = localDate(occurredAt ? new Date(occurredAt) : new Date());

    // 2) DEDUP: by (origin, external_id) first, then by content hash.
    let existing: { id: string; content_hash: string } | null = null;
    if (externalId) {
      const { data } = await db.from("sources").select("id, content_hash").eq("origin", origin)
        .eq("external_id", externalId).maybeSingle();
      existing = data;
    }
    if (!existing) {
      const { data } = await db.from("sources").select("id, content_hash").eq("content_hash", contentHash)
        .maybeSingle();
      if (data) {
        const { data: n } = await db.from("notes").select("id").eq("source_id", data.id).maybeSingle();
        await logEvent(db, "info", "duplicate_skipped", { reason: "content_hash" }, {
          source_id: data.id,
          origin,
          external_id: externalId,
        });
        return json(200, { status: "duplicate", source_id: data.id, note_id: n?.id ?? null });
      }
    } else if (existing.content_hash === contentHash) {
      const { data: n } = await db.from("notes").select("id").eq("source_id", existing.id).maybeSingle();
      await logEvent(db, "info", "duplicate_skipped", { reason: "external_id_unchanged" }, {
        source_id: existing.id,
        origin,
        external_id: externalId,
      });
      return json(200, { status: "duplicate", source_id: existing.id, note_id: n?.id ?? null });
    }

    const client = await resolveClient(db, payload.client);

    // 3) SOURCE + NOTE (insert, or update in place when the external item changed)
    let sourceId: string;
    let noteId: string;
    let status: "created" | "updated";
    const sourceRow = {
      type: payload.type,
      origin,
      external_id: externalId,
      url,
      client_id: client.id,
      occurred_at: occurredAt,
      raw_content: content, // redacted
      content_hash: contentHash,
    };

    if (existing) {
      status = "updated";
      sourceId = existing.id;
      const u = await db.from("sources").update({ ...sourceRow, ingested_at: new Date().toISOString() })
        .eq("id", sourceId);
      if (u.error) throw u.error;
      const { data: n } = await db.from("notes").select("id").eq("source_id", sourceId).maybeSingle();
      if (n) {
        noteId = n.id;
        const nu = await db.from("notes").update({
          title,
          body: content,
          note_date: noteDate,
          client_id: client.id ?? undefined,
          tagged_at: null, // re-run auto-tag on the new content
        }).eq("id", noteId);
        if (nu.error) throw nu.error;
      } else {
        const { data: ni, error } = await db.from("notes")
          .insert({ source_id: sourceId, client_id: client.id, title, body: content, note_date: noteDate })
          .select("id").single();
        if (error) throw error;
        noteId = ni.id;
      }
    } else {
      status = "created";
      const { data: s, error } = await db.from("sources").insert(sourceRow).select("id").single();
      if (error) {
        if ((error as { code?: string }).code === "23505") return json(200, { status: "duplicate" }); // race
        throw error;
      }
      sourceId = s.id;
      const { data: ni, error: ne } = await db.from("notes")
        .insert({ source_id: sourceId, client_id: client.id, title, body: content, note_date: noteDate })
        .select("id").single();
      if (ne) throw ne;
      noteId = ni.id;
    }

    if (scan.redactions > 0) {
      await logEvent(db, "warn", "secret_redacted", { redactions: scan.redactions, patterns: scan.findings }, {
        source_id: sourceId,
        origin,
        external_id: externalId,
      });
    }
    if (client.created) {
      await logEvent(db, "info", "client_created", { client_id: client.id }, { source_id: sourceId, origin });
    }

    // 4) Type-specific rows + deterministic tags
    if (payload.type === "call" || payload.type === "meeting_note") {
      const callRow: Record<string, unknown> = { source_id: sourceId, note_id: noteId, client_id: client.id, call_date: noteDate };
      const meta = payload.call_meta;
      if (meta) {
        // Source-provided structure (e.g. Fathom): stored now, refined by auto-tag later.
        // Same id scheme as auto-tag (hash of text), and "done" flags you set are kept.
        const { data: prev } = await db.from("calls").select("action_items").eq("source_id", sourceId).maybeSingle();
        const prevDone = new Map(
          ((prev?.action_items ?? []) as { id: string; done?: boolean }[]).map((a) => [a.id, !!a.done]),
        );
        if (meta.action_items?.length) {
          const items = [];
          for (const a of meta.action_items) {
            const text = scanAndRedact(a.text ?? "").text.trim();
            if (!text) continue;
            const id = (await sha256Hex(text.toLowerCase())).slice(0, 12);
            items.push({
              id,
              text,
              owner: a.owner ?? null,
              due: a.due ?? null,
              done: prevDone.get(id) || !!a.done,
              source: origin,
              playback_url: a.playback_url ?? null,
            });
          }
          callRow.action_items = items;
        }
        if (meta.attendees?.length) callRow.attendees = meta.attendees;
        if (meta.summary) {
          const s = scanAndRedact(meta.summary).text.trim();
          if (s) await db.from("notes").update({ summary: s }).eq("id", noteId).is("summary", null);
        }
      }
      const c = await db.from("calls").upsert(callRow, { onConflict: "source_id" });
      if (c.error) throw c.error;
    }
    // Every note gets a summary: Fathom's (above) or, failing that, a deterministic one from the body.
    // Auto-tag replaces it with Claude's summary when Claude is available.
    const fb = fallbackSummary(title, content);
    if (fb) await db.from("notes").update({ summary: fb }).eq("id", noteId).is("summary", null);

    await upsertLibraryRow(db, payload.type, noteId, title, content, payload.library);
    await applySystemTags(db, noteId, payload.type, origin, noteDate);

    // 5) Chunks now (cheap, keyword-searchable at once); embeddings are filled by the embed-worker
    //    in small batches, because gte-small on a long transcript exceeds one request's CPU budget.
    let chunks = 0;
    let embedError: string | null = null;
    try {
      chunks = (await rebuildNoteChunks(db, noteId)).chunks;
      if (chunks) EdgeRuntime.waitUntil(requestEmbeddingRun(db));
    } catch (e) {
      embedError = errorMessage(e);
      await logEvent(db, "error", "chunking_failed", { note_id: noteId, error: embedError }, { source_id: sourceId });
    }

    await logEvent(db, "info", status === "created" ? "ingested" : "updated", {
      note_id: noteId,
      type: payload.type,
      chunks,
      redactions: scan.redactions,
      caller,
    }, { source_id: sourceId, origin, external_id: externalId });

    // 6) Auto-tag in the background (response returns immediately; nightly retries failures)
    const deferTagging = params.get("defer_tagging") === "true" || !claudeConfigured();
    if (!deferTagging) {
      EdgeRuntime.waitUntil(
        tagNote(db, noteId).catch((e) =>
          logEvent(db, "error", "autotag_failed", { note_id: noteId, error: errorMessage(e) }, { source_id: sourceId })
        ),
      );
    }

    return json(status === "created" ? 201 : 200, {
      status,
      source_id: sourceId,
      note_id: noteId,
      chunks,
      embedding: chunks ? "queued (embed-worker)" : null,
      embed_error: embedError,
      redactions: scan.redactions,
      redaction_patterns: scan.findings,
      auto_tag: deferTagging ? "deferred to nightly-update" : "running in background",
    });
  } catch (e) {
    const msg = errorMessage(e);
    await logEvent(db, "error", "ingest_failed", { error: msg }, { origin, external_id: externalId });
    return json(500, { error: msg });
  }
});
