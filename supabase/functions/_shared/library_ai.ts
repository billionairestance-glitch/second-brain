// AI summary for frameworks / offers (Gemini). Used by ingest (on add/edit) and nightly-update (backfill).
import { aiText } from "./ai.ts";
import type { Db } from "./core.ts";
import { type LibraryKind, librarySummarySource } from "./summary.ts";

export async function writeLibrarySummary(db: Db, kind: LibraryKind, id: string, fields: Record<string, unknown>) {
  const src = librarySummarySource(kind, fields as never);
  if (!src) return false;
  const { text } = await aiText({
    system:
      "You summarise a consultant's service " + (kind === "framework" ? "framework" : "offer") +
      " in 1-2 plain sentences (max 45 words): what it is and who/when it is for. No preamble, no markdown.",
    user: src.slice(0, 8000),
    effort: "low",
    maxTokens: 2000, // thinking tokens count toward this limit on Gemini
  });
  const summary = text.trim().slice(0, 600);
  if (!summary) return false;
  const table = kind === "framework" ? "frameworks" : "offers";
  const { error } = await db.from(table).update({ ai_summary: summary, ai_summary_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
  return true;
}
