"use client";
import { invoke } from "../supabase";

export type Citation = { ref: number; note_id: string; title: string; source_type: string | null; url: string | null; date: string | null };
export type SearchResult = { note_id: string; title: string; date: string | null; source_type: string | null; source_origin: string | null; url: string | null; client_id: string | null; score: number; similarity: number | null; excerpts: string[] };

export type AskOutcome =
  | { kind: "answer"; question: string; answer: string; found: boolean; citations: Citation[]; model?: string }
  | { kind: "offline"; question: string; reason: string; message: string; sources: Citation[] }
  | { kind: "search"; question: string; results: SearchResult[] }
  | { kind: "error"; question: string; message: string };

export async function runAsk(question: string, scope: { client_id?: string } = {}): Promise<AskOutcome> {
  const r = await invoke<{ answer: string; found: boolean; citations: Citation[]; model?: string }>("ask", { question, ...scope });
  // the ask function's fixed "not found" reply still carries the app's old name
  if (r.ok) return { kind: "answer", question, answer: r.data.found ? r.data.answer : r.data.answer.replace("the Second Brain", "BrainOS"), found: r.data.found, citations: r.data.citations ?? [], model: r.data.model };
  if (r.status === 503) {
    const d = r.data ?? {};
    return { kind: "offline", question, reason: String(d.reason ?? "unavailable"), message: r.message, sources: (d.sources as Citation[]) ?? [] };
  }
  return { kind: "error", question, message: r.message };
}

export async function runSearch(query: string, matchCount = 10, scope: { client_id?: string } = {}): Promise<AskOutcome> {
  const r = await invoke<{ results: SearchResult[] }>("search", { query, match_count: matchCount, ...scope });
  if (r.ok) return { kind: "search", question: query, results: r.data.results ?? [] };
  return { kind: "error", question: query, message: r.message };
}
