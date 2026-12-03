// POST /functions/v1/embed-worker      Body: { "hop"?: number }
// Auth: verify_jwt = false; x-internal-secret (pg_net / cron, self-chaining) or x-ingest-secret, constant-time.
//
// Embeds pending chunks (embedding is null) in small batches. Edge Functions have a per-request
// CPU budget and gte-small inference is CPU-heavy, so each invocation embeds for ~0.9 s and, if
// chunks remain, hands off to a fresh invocation of itself (new CPU budget) until the backlog is
// empty. Started by ingest (via the request_embedding_run RPC), nightly-update, and a 5-minute
// cron safety net. Safe to run concurrently: the worst case is a chunk embedded twice.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { adminClient, authorize, CORS_HEADERS, errorMessage, json, logEvent } from "../_shared/core.ts";
import { embedPendingChunks } from "../_shared/embeddings.ts";

const MAX_HOPS = 300;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json(405, { error: "POST only" });

  const db = adminClient();
  if (!(await authorize(req, db))) return json(401, { error: "unauthorized" });

  let body: { hop?: number } = {};
  try {
    body = await req.json();
  } catch { /* defaults */ }
  const hop = Math.max(0, Number(body.hop ?? 0));

  try {
    const r = await embedPendingChunks(db, { maxChunks: 8, budgetMs: 900 });

    if (r.remaining && r.embedded > 0 && hop < MAX_HOPS) {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      for (const h of ["x-internal-secret", "x-ingest-secret"]) {
        const v = req.headers.get(h);
        if (v) headers[h] = v;
      }
      EdgeRuntime.waitUntil(
        fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/embed-worker`, {
          method: "POST",
          headers,
          body: JSON.stringify({ hop: hop + 1 }),
        }).then((res) => res.body?.cancel()).catch((e) => console.error("embed-worker hand-off failed:", errorMessage(e))),
      );
    } else if (!r.remaining && hop > 0) {
      await logEvent(db, "info", "embedding_backlog_cleared", { hops: hop + 1 });
    }

    return json(200, { ...r, hop });
  } catch (e) {
    const msg = errorMessage(e);
    await logEvent(db, "error", "embed_worker_failed", { hop, error: msg });
    return json(500, { error: msg, hop });
  }
});
