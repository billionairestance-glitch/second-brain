// POST /functions/v1/search
// Body: { "query": "...", "client_id"?: uuid, "tags"?: string[], "date_from"?: "YYYY-MM-DD",
//         "date_to"?: "YYYY-MM-DD", "match_count"?: 1-30 (default 15) }
// Auth: signed-in user JWT (RLS applies), x-ingest-secret, or x-internal-secret.
//
// Search by meaning + keywords WITHOUT an LLM: embeds the query with gte-small, runs hybrid_search,
// and returns matching notes (best first) with excerpts and links back to the source.
// Works even when ANTHROPIC_API_KEY has no credits. For a written answer, use `ask`.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { adminClient, authorize, CORS_HEADERS, errorMessage, json } from "../_shared/core.ts";
import { hybridSearch, parseFilters, scopedClient } from "../_shared/search.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json(405, { error: "POST only" });

  const admin = adminClient();
  const who = await authorize(req, admin, { allowUser: true });
  if (!who) return json(401, { error: "unauthorized: sign in, or send x-ingest-secret" });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid JSON body" });
  }
  const query = typeof body.query === "string" ? body.query.trim() : "";
  if (query.length < 2 || query.length > 1000) return json(400, { error: "query must be 2-1000 characters" });
  const { filters, error: filterError } = parseFilters(body);
  if (filterError) return json(400, { error: filterError });
  const k = Math.min(Math.max(Number(body.match_count ?? 15), 1), 30);

  try {
    const hits = await hybridSearch(scopedClient(req, admin, who.caller), query, filters, k);

    // Group chunk hits by note, keeping the best score and up to 3 excerpts per note.
    const byNote = new Map<string, {
      note_id: string;
      title: string;
      date: string;
      source_type: string | null;
      source_origin: string | null;
      url: string | null;
      client_id: string | null;
      score: number;
      similarity: number | null;
      excerpts: string[];
    }>();
    for (const h of hits) {
      const cur = byNote.get(h.note_id);
      const excerpt = h.content.length > 600 ? `${h.content.slice(0, 600)}…` : h.content;
      if (!cur) {
        byNote.set(h.note_id, {
          note_id: h.note_id,
          title: h.note_title,
          date: h.note_date,
          source_type: h.source_type,
          source_origin: h.source_origin,
          url: h.source_url,
          client_id: h.client_id,
          score: h.score,
          similarity: h.similarity,
          excerpts: [excerpt],
        });
      } else {
        cur.score = Math.max(cur.score, h.score);
        if (h.similarity != null) cur.similarity = Math.max(cur.similarity ?? 0, h.similarity);
        if (cur.excerpts.length < 3) cur.excerpts.push(excerpt);
      }
    }
    const results = [...byNote.values()].sort((a, b) => b.score - a.score);
    return json(200, { query, results, chunks_matched: hits.length });
  } catch (e) {
    return json(500, { error: errorMessage(e) });
  }
});
