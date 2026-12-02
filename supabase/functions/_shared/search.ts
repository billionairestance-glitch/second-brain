// Retrieval helpers shared by ask / pre-call-brief: caller-scoped DB client, filter parsing,
// hybrid search, and grouping chunks into numbered, citable sources.
import { createClient } from "npm:@supabase/supabase-js@2";
import type { Caller, Db } from "./core.ts";
import { UUID_RE } from "./core.ts";
import { embed } from "./embeddings.ts";

/**
 * Signed-in users query with THEIR JWT so RLS applies. Secret-authenticated callers
 * (webhooks, cron, scripts) use the service-role client.
 */
export function scopedClient(req: Request, admin: Db, caller: Caller): Db {
  if (caller !== "user") return admin;
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!url || !anon) throw new Error("SUPABASE_ANON_KEY not available; cannot run a user-scoped query");
  return createClient(url, anon, {
    global: { headers: { Authorization: req.headers.get("authorization") ?? "" } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface Filters {
  client_id: string | null;
  tags: string[] | null;
  date_from: string | null;
  date_to: string | null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseFilters(body: Record<string, unknown>): { filters: Filters; error?: string } {
  const f: Filters = { client_id: null, tags: null, date_from: null, date_to: null };
  if (body.client_id != null) {
    if (typeof body.client_id !== "string" || !UUID_RE.test(body.client_id)) return { filters: f, error: "client_id must be a UUID" };
    f.client_id = body.client_id;
  }
  if (body.tags != null) {
    if (!Array.isArray(body.tags) || body.tags.some((t) => typeof t !== "string")) return { filters: f, error: "tags must be an array of strings" };
    f.tags = (body.tags as string[]).slice(0, 20);
  }
  for (const k of ["date_from", "date_to"] as const) {
    if (body[k] != null) {
      if (typeof body[k] !== "string" || !DATE_RE.test(body[k] as string)) return { filters: f, error: `${k} must be YYYY-MM-DD` };
      f[k] = body[k] as string;
    }
  }
  return { filters: f };
}

export interface Hit {
  chunk_id: string;
  note_id: string;
  chunk_index: number;
  content: string;
  score: number;
  similarity: number | null;
  note_title: string;
  note_date: string;
  client_id: string | null;
  source_id: string | null;
  source_type: string | null;
  source_origin: string | null;
  source_url: string | null;
}

export async function hybridSearch(db: Db, query: string, filters: Filters, k: number): Promise<Hit[]> {
  const vec = await embed(query);
  const { data, error } = await db.rpc("hybrid_search", {
    query_text: query,
    query_embedding: JSON.stringify(vec),
    match_count: k,
    filter_client_id: filters.client_id,
    filter_tags: filters.tags,
    date_from: filters.date_from,
    date_to: filters.date_to,
  });
  if (error) throw error;
  return (data ?? []) as Hit[];
}

export interface SourceDoc {
  ref: number;
  note_id: string;
  title: string;
  date: string;
  source_type: string | null;
  origin: string | null;
  url: string | null;
  chunks: string[];
}

/** Group chunk hits by note (keeping rank order) and number them [1], [2], ... */
export function groupByNote(hits: Hit[]): SourceDoc[] {
  const byNote = new Map<string, SourceDoc>();
  for (const h of hits) {
    let doc = byNote.get(h.note_id);
    if (!doc) {
      doc = {
        ref: byNote.size + 1,
        note_id: h.note_id,
        title: h.note_title,
        date: h.note_date,
        source_type: h.source_type,
        origin: h.source_origin,
        url: h.source_url,
        chunks: [],
      };
      byNote.set(h.note_id, doc);
    }
    doc.chunks.push(h.content);
  }
  return [...byNote.values()];
}

const escAttr = (s: string | null) => (s ?? "").replace(/"/g, "'").replace(/[<>]/g, "");

export function renderSources(docs: SourceDoc[]): string {
  return docs
    .map((d) =>
      `<source ref="${d.ref}" title="${escAttr(d.title)}" date="${d.date}" type="${escAttr(d.source_type)}" origin="${escAttr(d.origin)}">\n` +
      d.chunks.join("\n---\n") +
      `\n</source>`
    )
    .join("\n\n");
}

export interface Citation {
  ref: number;
  note_id: string;
  title: string;
  source_type: string | null;
  url: string | null;
  date: string;
}

export const toCitation = (d: SourceDoc): Citation => ({
  ref: d.ref,
  note_id: d.note_id,
  title: d.title,
  source_type: d.source_type,
  url: d.url,
  date: d.date,
});

/** Refs cited inline as [n] or [n][m] / [n, m]. */
export function refsInText(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)) {
    for (const n of m[1].split(",")) out.add(Number(n.trim()));
  }
  return [...out];
}
