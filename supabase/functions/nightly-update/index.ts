// POST /functions/v1/nightly-update        (pg_cron calls this at 02:00 Europe/Belgrade)
// Body: { "pass"?: number, "trigger"?: "cron" | "manual", "day"?: "YYYY-MM-DD" }
//    or { "task": "weekly_review", "trigger"?: ..., "week_end"?: "YYYY-MM-DD" }  (Monday cron)
// Auth: verify_jwt = false; x-internal-secret (cron) or x-ingest-secret (manual), compared in constant time.
//
// Idempotent and safe to re-run. Each pass works within a time budget, then:
//   (c) re-chunks notes that are new or edited since they were last chunked
//   (a) embeds chunks that have no embedding: one small batch here, the rest via embed-worker
//       (gte-small is CPU-heavy and Edge Functions have a per-request CPU budget)
//   (b) auto-tags notes that are untagged or edited since their last tagging (needs ANTHROPIC_API_KEY)
//   (d) upserts the daily digest row for the day being summarised (yesterday, Belgrade time)
// If work remains, it schedules another pass of itself (up to MAX_PASSES).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { tagNote } from "../_shared/autotag.ts";
import { ClaudeUnavailable, claudeConfigured } from "../_shared/claude.ts";
import { addDays, adminClient, authorize, CORS_HEADERS, errorMessage, json, localDate, logEvent } from "../_shared/core.ts";
import { embedPendingChunks, rebuildNoteChunks, requestEmbeddingRun } from "../_shared/embeddings.ts";
import { fallbackSummary } from "../_shared/summary.ts";
import { writeLibrarySummary } from "../_shared/library_ai.ts";
import { runWeeklyReview } from "../_shared/weekly.ts";

const TIME_BUDGET_MS = Number(Deno.env.get("NIGHTLY_TIME_BUDGET_MS") ?? 120_000);
const MAX_PASSES = 6;
const TAG_RESERVE_MS = 35_000; // don't start a Claude call with less time than this left

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json(405, { error: "POST only" });

  const db = adminClient();
  const who = await authorize(req, db);
  if (!who) return json(401, { error: "unauthorized" });

  let body: { pass?: number; trigger?: string; day?: string; task?: string; week_end?: string } = {};
  try {
    body = await req.json();
  } catch { /* defaults */ }

  // Weekly review (cron path; the web app calls weekly-review with the owner's session instead).
  if (body.task === "weekly_review") {
    try {
      return json(200, await runWeeklyReview(db, db, { week_end: body.week_end, trigger: body.trigger }, who.caller));
    } catch (e) {
      const msg = errorMessage(e);
      await logEvent(db, "error", "weekly_review_failed", { error: msg });
      return json(500, { error: msg });
    }
  }
  const pass = Math.max(1, Number(body.pass ?? 1));
  const trigger = body.trigger ?? (who.caller === "internal" ? "cron" : "manual");
  const digestDay = body.day && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : addDays(localDate(), -1);

  const started = Date.now();
  const deadline = started + TIME_BUDGET_MS;
  const stats = {
    pass,
    trigger,
    reembedded_notes: 0,
    embedded_chunks: 0,
    tagged_notes: 0,
    fallback_summaries: 0,
    library_summaries: 0,
    library_summary_skipped: null as string | null,
    tag_skipped_reason: null as string | null,
    embedding_backlog: false,
    errors: [] as { step: string; note_id?: string; error: string }[],
    remaining: false,
  };

  // (c) new/edited notes -> rebuild chunks + embeddings
  try {
    const { data, error } = await db.rpc("notes_needing_work", { work: "embed", max_rows: 100 });
    if (error) throw error;
    if ((data ?? []).length === 100) stats.remaining = true;
    for (const { note_id } of (data ?? []) as { note_id: string }[]) {
      if (Date.now() > deadline - 10_000) {
        stats.remaining = true;
        break;
      }
      try {
        await rebuildNoteChunks(db, note_id);
        stats.reembedded_notes++;
      } catch (e) {
        stats.errors.push({ step: "reembed", note_id, error: errorMessage(e) });
      }
    }
  } catch (e) {
    stats.errors.push({ step: "reembed", error: errorMessage(e) });
  }

  // (a) chunks without embeddings: one small batch here (CPU budget), the rest via embed-worker
  try {
    const r = await embedPendingChunks(db, { maxChunks: 8, budgetMs: 900 });
    stats.embedded_chunks = r.embedded;
    if (r.remaining) {
      stats.embedding_backlog = true;
      await requestEmbeddingRun(db);
    }
  } catch (e) {
    stats.errors.push({ step: "embed_chunks", error: errorMessage(e) });
  }

  // (b) untagged / stale-tagged notes -> Claude
  if (!claudeConfigured()) {
    stats.tag_skipped_reason = "ANTHROPIC_API_KEY not set";
  } else {
    try {
      const { data, error } = await db.rpc("notes_needing_work", { work: "tag", max_rows: 25 });
      if (error) throw error;
      if ((data ?? []).length === 25) stats.remaining = true;
      for (const { note_id } of (data ?? []) as { note_id: string }[]) {
        if (Date.now() > deadline - TAG_RESERVE_MS) {
          stats.remaining = true;
          break;
        }
        try {
          await tagNote(db, note_id);
          stats.tagged_notes++;
        } catch (e) {
          stats.errors.push({ step: "autotag", note_id, error: errorMessage(e) });
          if (e instanceof ClaudeUnavailable) {
            // Account-level (e.g. no credits): every other note would fail identically; retry next night.
            stats.tag_skipped_reason = e.message;
            break;
          }
        }
      }
    } catch (e) {
      stats.errors.push({ step: "autotag", error: errorMessage(e) });
    }
  }

  // (e) safety net: any note still without a summary (e.g. inserted outside ingest) gets a fallback one
  try {
    const { data, error } = await db.from("notes").select("id, title, body").is("summary", null).limit(200);
    if (error) throw error;
    for (const n of (data ?? []) as { id: string; title: string; body: string }[]) {
      const s = fallbackSummary(n.title, n.body ?? "");
      if (!s) continue;
      const u = await db.from("notes").update({ summary: s }).eq("id", n.id).is("summary", null);
      if (u.error) throw u.error;
      stats.fallback_summaries++;
    }
  } catch (e) {
    stats.errors.push({ step: "summary", error: errorMessage(e) });
  }

  // (f) frameworks / offers without an AI summary (Claude was down when they were saved): max 20 per run
  if (!claudeConfigured()) {
    stats.library_summary_skipped = "ANTHROPIC_API_KEY not set";
  } else {
    try {
      const [fw, of] = await Promise.all([
        db.from("frameworks").select("id, description, use_when").is("ai_summary", null).limit(20),
        db.from("offers").select("id, description, ideal_client").is("ai_summary", null).limit(20),
      ]);
      if (fw.error) throw fw.error;
      if (of.error) throw of.error;
      const todo = [
        ...(fw.data ?? []).map((r) => ({ kind: "framework" as const, r })),
        ...(of.data ?? []).map((r) => ({ kind: "offer" as const, r })),
      ].slice(0, 20);
      for (const { kind, r } of todo) {
        if (Date.now() > deadline - TAG_RESERVE_MS) break;
        try {
          if (await writeLibrarySummary(db, kind, r.id, r)) stats.library_summaries++;
        } catch (e) {
          if (e instanceof ClaudeUnavailable) {
            stats.library_summary_skipped = e.message;
            break;
          }
          stats.errors.push({ step: "library_summary", error: errorMessage(e) });
        }
      }
    } catch (e) {
      stats.errors.push({ step: "library_summary", error: errorMessage(e) });
    }
  }

  // (d) daily digest (upsert: re-runs append to content.runs instead of duplicating)
  let digestId: string | null = null;
  try {
    const { data, error } = await db.rpc("upsert_daily_digest", {
      p_day: digestDay,
      p_run: { ...stats, errors: stats.errors.length, duration_ms: Date.now() - started },
    });
    if (error) throw error;
    digestId = data as string;
  } catch (e) {
    stats.errors.push({ step: "digest", error: errorMessage(e) });
  }

  await logEvent(db, stats.errors.length ? "warn" : "info", "nightly_run", {
    ...stats,
    digest_day: digestDay,
    duration_ms: Date.now() - started,
  });

  // Continue in a fresh invocation if there's backlog (forwards the caller's own auth header).
  // Only continue if this pass actually made progress, so a persistent failure can't loop.
  const progressed = stats.reembedded_notes + stats.embedded_chunks + stats.tagged_notes > 0;
  if (stats.remaining && progressed && pass < MAX_PASSES) {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    for (const h of ["x-internal-secret", "x-ingest-secret"]) {
      const v = req.headers.get(h);
      if (v) headers[h] = v;
    }
    EdgeRuntime.waitUntil(
      fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/nightly-update`, {
        method: "POST",
        headers,
        body: JSON.stringify({ pass: pass + 1, trigger, day: digestDay }),
      }).then((r) => r.body?.cancel()).catch((e) => console.error("continuation failed:", errorMessage(e))),
    );
  }

  return json(200, { ok: stats.errors.length === 0, digest_id: digestId, digest_day: digestDay, ...stats });
});
