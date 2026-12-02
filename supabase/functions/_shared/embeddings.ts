// gte-small embeddings (built into the Supabase Edge runtime, 384 dims, no API key)
// plus helpers to (re)build a note's chunks.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { chunkText } from "./chunker.ts";
import type { Db } from "./core.ts";

export const EMBEDDING_MODEL = "gte-small";
export const EMBEDDING_DIMS = 384;

// deno-lint-ignore no-explicit-any
let session: any = null;

export async function embed(text: string): Promise<number[]> {
  session ??= new Supabase.ai.Session(EMBEDDING_MODEL);
  const out = await session.run(text, { mean_pool: true, normalize: true });
  const vec = Array.from(out as ArrayLike<number>);
  if (vec.length !== EMBEDDING_DIMS) throw new Error(`expected ${EMBEDDING_DIMS}-dim embedding, got ${vec.length}`);
  return vec;
}

/** What actually gets embedded: the note title gives each chunk context. */
function embeddingInput(title: string, content: string): string {
  return `${title}\n\n${content}`;
}

/**
 * Re-chunk one note WITHOUT embedding. Edge Functions have a small per-request CPU budget and
 * gte-small inference is CPU-heavy, so a long transcript can't be embedded in one request.
 * Chunks are written with embedding = null (keyword-searchable immediately) and the embed-worker
 * fills embeddings in small batches. notes.embedded_at = time this re-chunk STARTED ("chunked at"),
 * so an edit that lands mid-run is picked up next time.
 */
export async function rebuildNoteChunks(db: Db, noteId: string): Promise<{ chunks: number }> {
  const startedAt = new Date().toISOString();
  const { data: note, error } = await db.from("notes").select("id, title, body").eq("id", noteId).single();
  if (error) throw error;

  const rows = chunkText(note.body).map((p, i) => ({
    note_id: noteId,
    chunk_index: i,
    content: p.content,
    token_count: p.tokens,
    embedding: null,
    embedding_model: null,
    embedded_at: null,
  }));

  const del = await db.from("chunks").delete().eq("note_id", noteId);
  if (del.error) throw del.error;
  if (rows.length) {
    const ins = await db.from("chunks").insert(rows);
    if (ins.error) throw ins.error;
  }
  const upd = await db.from("notes").update({ embedded_at: startedAt }).eq("id", noteId);
  if (upd.error) throw upd.error;
  return { chunks: rows.length };
}

/**
 * Embed pending chunks (embedding is null) within a small time budget, so one request stays
 * well under the Edge CPU limit. Always embeds at least one chunk if any are pending.
 * remaining = whether pending chunks are left afterwards (caller re-invokes the worker).
 */
export async function embedPendingChunks(
  db: Db,
  opts: { maxChunks?: number; budgetMs?: number } = {},
): Promise<{ embedded: number; remaining: boolean }> {
  const maxChunks = opts.maxChunks ?? 8;
  const budgetMs = opts.budgetMs ?? 900;
  const { data, error } = await db
    .from("chunks")
    .select("id, content, notes!inner(title)")
    .is("embedding", null)
    .order("created_at")
    .order("chunk_index")
    .limit(maxChunks);
  if (error) throw error;

  const started = Date.now();
  let embedded = 0;
  for (const row of data ?? []) {
    if (embedded > 0 && Date.now() - started > budgetMs) break;
    // deno-lint-ignore no-explicit-any
    const title = (row as any).notes?.title ?? "";
    const vec = await embed(embeddingInput(title, row.content));
    const { error: e } = await db
      .from("chunks")
      .update({
        embedding: JSON.stringify(vec),
        embedding_model: EMBEDDING_MODEL,
        embedded_at: new Date().toISOString(),
      })
      .eq("id", row.id);
    if (e) throw e;
    embedded++;
  }

  const { count, error: cErr } = await db.from("chunks").select("id", { count: "exact", head: true }).is("embedding", null);
  if (cErr) throw cErr;
  return { embedded, remaining: (count ?? 0) > 0 };
}

/** Ask the database to start the embed-worker (pg_net + Vault secret). Fire-and-forget. */
export function requestEmbeddingRun(db: Db): Promise<void> {
  return Promise.resolve(db.rpc("request_embedding_run")).then(({ error }) => {
    if (error) console.error("request_embedding_run failed:", error.message);
  });
}
